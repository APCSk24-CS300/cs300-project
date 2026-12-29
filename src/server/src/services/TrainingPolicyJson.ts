import type { PolicyValidationIssue } from './TrainingPolicyDeclarativeModel.ts';

export const maxTrainingPolicyBytes = 1024 * 1024;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export function pointer(path: string, key: string | number): string {
	return path + '/' + String(key).replaceAll('~', '~0').replaceAll('/', '~1');
}

export function comparePolicyText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function compareKeys(a: string, b: string): number {
	return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

class InvalidPolicyDocument extends Error {
	readonly issue: PolicyValidationIssue;

	constructor(issue: PolicyValidationIssue) {
		super(issue.message);
		this.issue = issue;
	}
}

/**
 * JSON.parse cannot report overwritten keys or numeric coercion. Tokenize first,
 * letting the platform decode individual JSON strings and their escapes.
 */
export function readTrainingPolicyJson(bytes: Uint8Array): { value: Json } | { issue: PolicyValidationIssue } {
	if (!(bytes instanceof Uint8Array) || bytes.byteLength > maxTrainingPolicyBytes) {
		return { issue: { code: 'INVALID_DOCUMENT', path: '', message: 'Provide UTF-8 bytes up to 1 MiB.' } };
	}
	let source: string;
	try {
		source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return { issue: { code: 'INVALID_DOCUMENT', path: '', message: 'Document is not valid UTF-8.' } };
	}

	const tokens = /[ \t\r\n]*("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|[{}\[\],:])/y;
	let offset = 0;
	let start = 0;
	let token: string | undefined;
	function next() {
		tokens.lastIndex = offset;
		const match = tokens.exec(source);
		token = match?.[1];
		start = match ? tokens.lastIndex - token!.length : offset;
		if (match) offset = tokens.lastIndex;
	}
	function invalid(path: string, message: string): never {
		throw new InvalidPolicyDocument({ code: 'INVALID_DOCUMENT', path, offset: start, message });
	}
	function stringValue(path: string): string {
		if (!token?.startsWith('"')) invalid(path, 'Expected a JSON string.');
		const value = JSON.parse(token) as string;
		if (/[\ud800-\udfff]/u.test(value)) invalid(path, 'Text must contain only Unicode scalar values.');
		return value.normalize('NFC');
	}
	function expect(expected: string, path: string) {
		if (token !== expected) invalid(path, 'Expected JSON token ' + expected + '.');
		next();
	}
	function take(value: string): boolean {
		if (token !== value) return false;
		next();
		return true;
	}
	function read(path: string, depth: number): Json {
		if (depth > 32) invalid(path, 'Document nesting exceeds the policy profile.');
		if (token === '{') {
			next();
			const result: { [key: string]: Json } = Object.create(null);
			if (take('}')) return result;
			do {
				const key = stringValue(path);
				const property = pointer(path, key);
				if (Object.hasOwn(result, key)) invalid(property, 'Duplicate property after Unicode normalization.');
				next();
				expect(':', property);
				result[key] = read(property, depth + 1);
			} while (take(','));
			expect('}', path);
			return result;
		}
		if (token === '[') {
			next();
			const result: Json[] = [];
			if (take(']')) return result;
			do {
				result.push(read(pointer(path, result.length), depth + 1));
			} while (take(','));
			expect(']', path);
			return result;
		}
		if (!token) invalid(path, 'Expected a JSON value.');
		let value: Json;
		if (token.startsWith('"')) value = stringValue(path);
		else if (token === 'true' || token === 'false') value = token === 'true';
		else if (token === 'null') value = null;
		else if (/^-?[0-9]/.test(token)) {
			const integer = exactJsonInteger(token);
			if (integer === undefined) invalid(path, 'JSON numbers must represent exact safe integers. Use decimal strings for measurements.');
			value = integer;
		} else invalid(path, 'Expected a JSON value.');
		next();
		return value;
	}
	try {
		next();
		const value = read('', 0);
		if (token !== undefined || /[^ \t\r\n]/.test(source.slice(offset))) invalid('', 'Unexpected content after the JSON value.');
		return { value };
	} catch (error) {
		if (error instanceof InvalidPolicyDocument) return { issue: error.issue };
		throw error;
	}
}

function exactJsonInteger(token: string): number | undefined {
	const [mantissa, exponent] = token.split(/[eE]/);
	const [whole, fraction = ''] = mantissa.replace(/^-/, '').split('.');
	const digits = (whole + fraction).replace(/^0+/, '');
	if (!digits) return 0;
	const significant = digits.replace(/0+$/, '');
	const trailing = digits.length - significant.length + Number(exponent ?? 0) - fraction.length;
	if (trailing < 0 || significant.length + trailing > 16) return;
	const value = Number(token);
	if (Number.isSafeInteger(value)) return value;
}

export function canonicalPolicyJson(value: unknown): string {
	if (Array.isArray(value)) return '[' + value.map(canonicalPolicyJson).join(',') + ']';
	if (value !== null && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		return '{' + Object.keys(record).sort(compareKeys).map(key =>
			JSON.stringify(key) + ':' + canonicalPolicyJson(record[key])).join(',') + '}';
	}
	return JSON.stringify(value);
}

type SortKey = string | number;
const documentOrdering: Partial<Record<string, readonly string[]>> = {
	sections: ['sectionKey'], rules: ['ruleKey'], categories: ['category'], groups: ['key'],
	gradeBands: ['minimumInclusive', 'gradeKey'], exceptions: ['key'], ceilings: ['discipline'],
	localization: ['kind', 'key'], relationships: ['scope', 'op', 'sourceGroup', 'targetGroup'],
};
const arrayBounds: Partial<Record<string, number>> = {
	sections: 256, rules: 512, categories: 32, groups: 256, gradeBands: 16, exceptions: 24,
	ceilings: 2, localization: 1000, relationships: 512, allOf: 16, appliesWhen: 16, when: 8,
	allowedLanes: 4, value: 11,
};

/** Stable positions in semantic and schema diagnostics, even for malformed rows. */
export function orderTrainingPolicyDocument(value: Json): PolicyValidationIssue | undefined {
	let exceedsBounds = false;
	function order(node: Json, field: string) {
		if (Array.isArray(node)) {
			const limit = Object.hasOwn(arrayBounds, field) ? arrayBounds[field] : undefined;
			if (limit !== undefined && node.length > limit) {
				exceedsBounds = true;
				return;
			}
			node.forEach(item => order(item, ''));
			if (limit !== undefined) {
				node.forEach(item => normalizeRows(item, field));
				const keys = Object.hasOwn(documentOrdering, field) ? documentOrdering[field] : undefined;
				const rows = node.map(item => ({ item, bytes: canonicalPolicyJson(item),
					keys: keys?.map(key => sortKey(item, key)) ?? [] }));
				rows.sort((a, b) => {
					for (let i = 0; i < a.keys.length; i++) {
						const left = a.keys[i], right = b.keys[i];
						const order = typeof left === 'number' && typeof right === 'number'
							? left - right : comparePolicyText(String(left), String(right));
						if (order) return order;
					}
					return comparePolicyText(a.bytes, b.bytes);
				});
				rows.forEach(({ item }, index) => { node[index] = item; });
			}
		} else if (node && typeof node === 'object') {
			for (const key of Object.keys(node)) order(node[key], key);
		}
	}
	function normalizeRows(item: Json, field: string) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) return;
		if (field === 'relationships' && ['allow', 'exclusive', 'review'].includes(String(item.op)) &&
			typeof item.sourceGroup === 'string' && typeof item.targetGroup === 'string' &&
			item.sourceGroup > item.targetGroup) {
			[item.sourceGroup, item.targetGroup] = [item.targetGroup, item.sourceGroup];
		}
	}
	function findBound(node: Json, path: string, field: string): PolicyValidationIssue | undefined {
		if (Array.isArray(node)) {
			const limit = Object.hasOwn(arrayBounds, field) ? arrayBounds[field] : undefined;
			if (limit !== undefined && node.length > limit) {
				return { code: 'SCHEMA_VIOLATION', path, message: 'Array exceeds ' + limit + ' items.' };
			}
			for (const [index, item] of node.entries()) {
				const issue = findBound(item, pointer(path, index), '');
				if (issue) return issue;
			}
		} else if (node && typeof node === 'object') {
			for (const key of Object.keys(node).sort(compareKeys)) {
				const issue = findBound(node[key], pointer(path, key), key);
				if (issue) return issue;
			}
		}
	}
	order(value, '');
	if (exceedsBounds) return findBound(value, '', '');
}

function sortKey(value: Json, key: string): SortKey {
	const field = value && typeof value === 'object' && !Array.isArray(value) ? value[key] : undefined;
	return typeof field === 'number' || typeof field === 'string' ? field : '';
}
