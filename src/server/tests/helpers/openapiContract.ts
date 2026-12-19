// Checks a response body against docs/api/openapi.yaml (constitution Principle VIII). Used by the admin integration
// tests so the server cannot drift from the contract. Paths are relative to the server URL, for example
// `/admin/users/u1/role` (the `/api/v1` prefix is stripped when present).
import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import { parse } from 'yaml';

const SPEC_URL = new URL('../../../../docs/api/openapi.yaml', import.meta.url);

type Json = Record<string, any>;

/** OpenAPI 3.0 `nullable` becomes `anyOf [schema, null]`, because Ajv wants `type` next to `nullable` and the contract uses `allOf`. */
function rewriteNullable(node: any): any {
	if (Array.isArray(node)) return node.map(rewriteNullable);
	if (node === null || typeof node !== 'object') return node;
	const copy: Json = {};
	for (const [k, v] of Object.entries(node)) copy[k] = rewriteNullable(v);
	if (copy.nullable === true) {
		delete copy.nullable;
		return { anyOf: [copy, { type: 'null' }] };
	}
	return copy;
}

const doc: Json = parse(readFileSync(SPEC_URL, 'utf8'));
const schemaDoc: Json = { ...doc, components: { ...doc.components, schemas: rewriteNullable(doc.components.schemas) } };
// rewriteNullable on the whole document would also wrap nullable parameters; only the schemas matter for bodies.
for (const [path, item] of Object.entries<Json>(doc.paths)) schemaDoc.paths[path] = rewriteNullable(item);

const ajv = new Ajv({ strict: false, allErrors: true, validateFormats: false });
ajv.addSchema(schemaDoc, 'openapi');

const escapePointer = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1');

function templateMatcher(template: string): RegExp {
	return new RegExp('^' + template.split(/(\{[^}]+\})/).map(p => p.startsWith('{') ? '[^/]+' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('') + '$');
}
const matchers = Object.keys(doc.paths).map(t => ({ template: t, re: templateMatcher(t) }));

/** The JSON pointer (inside the document) to the JSON schema of a documented response, or why there is none. */
function responseSchemaPointer(method: string, path: string, status: number): string | { error: string } {
	const clean = path.split('?')[0].replace(/^\/api\/v1/, '').replace(/\/+$/, '') || '/';
	const hit = matchers.find(m => m.re.test(clean));
	if (!hit) return { error: `No path in openapi.yaml matches ${clean}` };
	const op = doc.paths[hit.template][method.toLowerCase()];
	if (!op) return { error: `${method} ${hit.template} is not defined in openapi.yaml` };
	let response = op.responses?.[String(status)];
	let base = `#/paths/${escapePointer(hit.template)}/${method.toLowerCase()}/responses/${status}`;
	if (!response) return { error: `${method} ${hit.template} does not document status ${status}` };
	if (response.$ref) {
		base = response.$ref;
		response = response.$ref.replace(/^#\//, '').split('/').reduce((o: any, k: string) => o?.[k], doc);
	}
	const content = response?.content?.['application/json'];
	if (!content?.schema) return { error: `${method} ${hit.template} ${status} documents no JSON body` };
	return `${base}/content/application~1json/schema`;
}

/**
 * Asserts that a response body matches the documented JSON schema for that operation and status.
 * @throws {Error} With the operation, status and the first validation error, or when the operation or status is not documented.
 *
 * @example
 * assertMatchesContract('GET', '/admin/users?page=1', 200, body);
 */
export function assertMatchesContract(method: string, path: string, status: number, body: unknown): void {
	const pointer = responseSchemaPointer(method, path, status);
	if (typeof pointer !== 'string') throw new Error(pointer.error);
	const validate = ajv.compile({ $ref: `openapi${pointer}` });
	if (!validate(body)) {
		const first = validate.errors?.[0];
		throw new Error(`${method} ${path} ${status} does not match openapi.yaml: ${first?.instancePath || '(root)'} ${first?.message}. Body: ${JSON.stringify(body).slice(0, 300)}`);
	}
}

/**
 * Asserts the headers and the first bytes of a file response (report export, import template): status 200, the content type, an
 * attachment, no caching, and the signature of the format (`EF BB BF` for a CSV with a byte order mark, `%PDF-` for a PDF).
 */
export function assertFileResponse(res: { status: number, headers: { get(name: string): string | null } }, bytes: Uint8Array, kind: 'csv' | 'pdf'): void {
	if (res.status !== 200) throw new Error(`Expected a file (200) but got ${res.status}`);
	const type = res.headers.get('content-type') ?? '';
	const expected = kind === 'csv' ? 'text/csv' : 'application/pdf';
	if (!type.startsWith(expected)) throw new Error(`Content-Type is ${type}, expected ${expected}`);
	if (kind === 'csv' && !type.toLowerCase().includes('utf-8')) throw new Error('A CSV must declare charset=utf-8');
	if (!/^attachment;/i.test(res.headers.get('content-disposition') ?? '')) throw new Error('Content-Disposition must be an attachment');
	if ((res.headers.get('cache-control') ?? '').toLowerCase() !== 'no-store') throw new Error('Cache-Control must be no-store');
	if (res.headers.get('x-content-type-options')?.toLowerCase() !== 'nosniff') throw new Error('X-Content-Type-Options must be nosniff');
	const head = Buffer.from(bytes.subarray(0, 5));
	if (kind === 'csv' && !(head[0] === 0xEF && head[1] === 0xBB && head[2] === 0xBF)) throw new Error('A CSV must start with a UTF-8 byte order mark');
	if (kind === 'pdf' && head.toString('latin1') !== '%PDF-') throw new Error('A PDF must start with %PDF-');
}
