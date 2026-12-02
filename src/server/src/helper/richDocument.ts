// Rich content of activity descriptions and announcement messages (spec 007 D-046 to D-048, D-076): a Tiptap (ProseMirror) JSON document.
// The server checks the whole document against an allowlist with its own code (no Tiptap dependency on the server). Nothing is stripped or
// repaired: a document with one disallowed part is refused as a whole, with the path of the first problems, and nothing is stored.

/** The eight text colours a document may use, stored as these keys and never as a free colour value (D-091). */
export const TEXT_COLORS = ['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'purple'] as const;
export type TextColor = typeof TEXT_COLORS[number];

/** The alignments a paragraph or a heading may carry (D-096). Left is the default; the client does not store it. */
export const TEXT_ALIGNS = ['left', 'center', 'right', 'justify'] as const;
/** The alignments of an image (D-097). Center is the default; the client does not store it. */
export const IMAGE_ALIGNS = ['left', 'center', 'right'] as const;

export interface RichMark { type: 'bold' | 'italic' | 'underline' | 'strike' | 'link' | 'textColor', attrs?: { href?: string, color?: string } }

export interface RichNode {
	type: string,
	attrs?: { level?: number, attachmentId?: string, alt?: string, start?: number, textAlign?: string },
	content?: RichNode[],
	text?: string,
	marks?: RichMark[]
}

export interface RichDocument { type: 'doc', content: RichNode[] }

export interface RichIssue { path: string, code: string, message: string }

export type RichResult = { ok: true, doc: RichDocument, plainText: string } | { ok: false, issues: RichIssue[] };

export interface RichOptions {
	/**
	 * Attachment ids that an `image` node may use: the non-deleted inline images of the same activity. When omitted, no image is accepted
	 * (a new activity has no attachments yet), so an image is always refused unless its attachment is known.
	 */
	imageIds?: ReadonlySet<string>
}

export const MAX_DOCUMENT_BYTES = 100 * 1024;
export const MAX_DEPTH = 10;
const MAX_ISSUES = 10;
const MAX_TEXT = 20_000;
const MAX_HREF = 2_000;

const INLINE = new Set(['text', 'hardBreak']);
const BLOCKS_IN_DOC = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'image', 'horizontalRule']);
const MARKS = new Set(['bold', 'italic', 'underline', 'strike', 'link', 'textColor']);
const BLOCKS_IN_ITEM = new Set(['paragraph', 'bulletList', 'orderedList', 'image']);
const NODE_KEYS = new Set(['type', 'attrs', 'content', 'text', 'marks']);
const ATTACHMENT_ID = /^[0-9]{1,18}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An absolute `https:` address, no spaces or control characters, with a host. `http:`, `javascript:`, `data:` and relative links are refused. */
export function isHttpsUrl(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > MAX_HREF || !/^https:\/\//i.test(value) || /[\s\u0000-\u001f\u007f]/.test(value)) return false;
	try {
		const url = new URL(value);
		return url.protocol === 'https:' && url.hostname !== '';
	} catch {
		return false;
	}
}

class Checker {
	issues: RichIssue[] = [];
	private readonly options: RichOptions;

	constructor(options: RichOptions) {
		this.options = options;
	}

	add(path: string, code: string, message: string): void {
		if (this.issues.length < MAX_ISSUES) this.issues.push({ path, code, message });
	}

	attrs(path: string, value: unknown, allowed: string[]): Record<string, unknown> {
		if (value === undefined) return {};
		if (!isRecord(value)) {
			this.add(`${path}.attrs`, 'INVALID_TYPE', 'attrs must be an object');
			return {};
		}
		for (const key of Object.keys(value)) if (!allowed.includes(key)) this.add(`${path}.attrs.${key}`, 'NOT_ALLOWED', `The attribute ${key} is not allowed`);
		return value;
	}

	marks(path: string, value: unknown): void {
		if (value === undefined) return;
		if (!Array.isArray(value)) return this.add(`${path}.marks`, 'INVALID_TYPE', 'marks must be a list');
		const seen = new Set<string>();
		value.forEach((m, i) => {
			const mp = `${path}.marks[${i}]`;
			if (!isRecord(m)) return this.add(mp, 'INVALID_TYPE', 'A mark must be an object');
			for (const key of Object.keys(m)) if (key !== 'type' && key !== 'attrs') this.add(`${mp}.${key}`, 'NOT_ALLOWED', `The property ${key} is not allowed`);
			const type = m.type;
			if (typeof type !== 'string' || !MARKS.has(type)) return this.add(`${mp}.type`, 'NOT_ALLOWED', `The mark ${String(type)} is not allowed`);
			if (seen.has(type)) this.add(mp, 'DUPLICATE', `The mark ${type} is repeated`);
			seen.add(type);
			if (type === 'link') {
				const attrs = this.attrs(mp, m.attrs, ['href']);
				if (!isHttpsUrl(attrs.href)) this.add(`${mp}.attrs.href`, 'INVALID_LINK', 'A link must be an absolute https address');
			} else if (type === 'textColor') {
				const attrs = this.attrs(mp, m.attrs, ['color']);
				if (!(TEXT_COLORS as readonly unknown[]).includes(attrs.color)) this.add(`${mp}.attrs.color`, 'INVALID_VALUE', `A text colour is one of ${TEXT_COLORS.join(', ')}`);
			} else if (m.attrs !== undefined && !(isRecord(m.attrs) && Object.keys(m.attrs).length === 0)) {
				this.add(`${mp}.attrs`, 'NOT_ALLOWED', `The mark ${type} takes no attributes`);
			}
		});
	}

	/** `textAlign`, when present, is one of the four values; a missing value (null, empty) is not one of them. */
	textAlign(path: string, attrs: Record<string, unknown>, values: readonly string[] = TEXT_ALIGNS): void {
		if ('textAlign' in attrs && !(values as readonly unknown[]).includes(attrs.textAlign)) this.add(`${path}.attrs.textAlign`, 'INVALID_VALUE', `textAlign is one of ${values.join(', ')}`);
	}

	node(path: string, value: unknown, parentAllows: Set<string>, depth: number): void {
		if (!isRecord(value)) return this.add(path, 'INVALID_TYPE', 'A node must be an object');
		if (depth > MAX_DEPTH) return this.add(path, 'TOO_DEEP', `Nesting is limited to ${MAX_DEPTH} levels`);
		for (const key of Object.keys(value)) if (!NODE_KEYS.has(key)) this.add(`${path}.${key}`, 'NOT_ALLOWED', `The property ${key} is not allowed`);
		const type = value.type;
		if (typeof type !== 'string' || !(parentAllows.has(type))) {
			return this.add(`${path}.type`, 'NOT_ALLOWED', `The node ${String(type)} is not allowed here`);
		}
		if (type !== 'text' && value.text !== undefined) this.add(`${path}.text`, 'NOT_ALLOWED', 'Only a text node has text');
		if (type !== 'text' && value.marks !== undefined) this.add(`${path}.marks`, 'NOT_ALLOWED', 'Only a text node has marks');
		const children = (allowed: Set<string>, required = false): void => {
			if (value.content === undefined) {
				if (required) this.add(`${path}.content`, 'REQUIRED', 'This node needs content');
				return;
			}
			if (!Array.isArray(value.content)) return this.add(`${path}.content`, 'INVALID_TYPE', 'content must be a list');
			if (required && value.content.length === 0) this.add(`${path}.content`, 'REQUIRED', 'This node needs content');
			value.content.forEach((child, i) => this.node(`${path}.content[${i}]`, child, allowed, depth + 1));
		};
		const noChildren = (): void => {
			if (value.content !== undefined && !(Array.isArray(value.content) && value.content.length === 0)) this.add(`${path}.content`, 'NOT_ALLOWED', `The node ${type} has no content`);
		};
		switch (type) {
			case 'paragraph':
				// a paragraph of a list keeps the default alignment (D-096)
				this.textAlign(path, this.attrs(path, value.attrs, parentAllows === BLOCKS_IN_ITEM ? [] : ['textAlign']));
				return children(INLINE);
			case 'heading': {
				const attrs = this.attrs(path, value.attrs, ['level', 'textAlign']);
				this.textAlign(path, attrs);
				if (attrs.level !== 1 && attrs.level !== 2 && attrs.level !== 3) this.add(`${path}.attrs.level`, 'NOT_ALLOWED', 'A heading is level 1, 2 or 3');
				return children(INLINE);
			}
			case 'bulletList':
				this.attrs(path, value.attrs, []);
				return children(new Set(['listItem']), true);
			case 'orderedList': {
				const attrs = this.attrs(path, value.attrs, ['start']);
				if (attrs.start !== undefined && !(Number.isInteger(attrs.start) && (attrs.start as number) >= 1 && (attrs.start as number) <= 1_000_000)) this.add(`${path}.attrs.start`, 'INVALID_VALUE', 'start must be a whole number from 1');
				return children(new Set(['listItem']), true);
			}
			case 'listItem':
				this.attrs(path, value.attrs, []);
				return children(BLOCKS_IN_ITEM, true);
			case 'hardBreak':
			case 'horizontalRule':
				this.attrs(path, value.attrs, []);
				return noChildren();
			case 'text':
				noChildren();
				this.attrs(path, value.attrs, []);
				if (typeof value.text !== 'string' || value.text === '') this.add(`${path}.text`, 'REQUIRED', 'A text node needs text');
				else if (value.text.length > MAX_TEXT) this.add(`${path}.text`, 'TOO_LONG', `A text node is limited to ${MAX_TEXT} characters`);
				return this.marks(path, value.marks);
			case 'image': {
				noChildren();
				const attrs = this.attrs(path, value.attrs, ['attachmentId', 'alt', 'textAlign']);
				this.textAlign(path, attrs, IMAGE_ALIGNS);
				const id = attrs.attachmentId;
				if (typeof id !== 'string' || !ATTACHMENT_ID.test(id)) this.add(`${path}.attrs.attachmentId`, 'INVALID_VALUE', 'An image needs the id of an attachment of this activity');
				else if (!this.options.imageIds?.has(id)) this.add(`${path}.attrs.attachmentId`, 'UNKNOWN_ATTACHMENT', 'This image is not an inline image of this activity, or it was deleted');
				if (attrs.alt !== undefined && (typeof attrs.alt !== 'string' || attrs.alt.length > 200)) this.add(`${path}.attrs.alt`, 'INVALID_VALUE', 'alt text is at most 200 characters');
				return;
			}
		}
	}
}

/** The text of a document, one line per block, lists one line per item. Used for notifications, search, the AI view and blank checks. */
export function toPlainText(doc: RichDocument): string {
	const lines: string[] = [];
	const inline = (node: RichNode): string => (node.type === 'text' ? (node.text ?? '') : node.type === 'hardBreak' ? '\n' : (node.content ?? []).map(inline).join(''));
	const block = (node: RichNode): void => {
		switch (node.type) {
			case 'paragraph':
			case 'heading':
				lines.push((node.content ?? []).map(inline).join(''));
				return;
			case 'bulletList':
			case 'orderedList':
			case 'listItem':
				(node.content ?? []).forEach(block);
				return;
			default:
		}
	};
	doc.content.forEach(block);
	return lines.join('\n').trim();
}

/** A plain-text value as a document: one paragraph per line (an older plain-text description, an imported column). */
export function textToDoc(text: string): RichDocument {
	const lines = text.replace(/\r\n?/g, '\n').split('\n');
	return { type: 'doc', content: lines.map((line): RichNode => (line === '' ? { type: 'paragraph' } : { type: 'paragraph', content: [{ type: 'text', text: line }] })) };
}

/**
 * Checks a whole document. Returns the document and its plain text, or up to ten issues with the path of each (for example
 * `content[2].content[0].marks[0].attrs.href`). The input is never changed.
 *
 * @example <caption>Usage</caption>
 * const out = validateRichDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] });
 * if (out.ok) store(out.doc, out.plainText);
 */
export function validateRichDocument(value: unknown, options: RichOptions = {}): RichResult {
	const checker = new Checker(options);
	if (!isRecord(value)) return { ok: false, issues: [{ path: '', code: 'INVALID_TYPE', message: 'The document must be an object' }] };
	let size = 0;
	try {
		size = Buffer.byteLength(JSON.stringify(value), 'utf8');
	} catch {
		return { ok: false, issues: [{ path: '', code: 'INVALID_TYPE', message: 'The document is not valid JSON' }] };
	}
	if (size > MAX_DOCUMENT_BYTES) return { ok: false, issues: [{ path: '', code: 'TOO_LARGE', message: `The document is limited to ${MAX_DOCUMENT_BYTES / 1024} KB` }] };
	for (const key of Object.keys(value)) if (key !== 'type' && key !== 'content') checker.add(key, 'NOT_ALLOWED', `The property ${key} is not allowed`);
	if (value.type !== 'doc') checker.add('type', 'NOT_ALLOWED', 'The document must have type doc');
	if (!Array.isArray(value.content)) checker.add('content', 'REQUIRED', 'The document needs content');
	else value.content.forEach((child, i) => checker.node(`content[${i}]`, child, BLOCKS_IN_DOC, 1));
	if (checker.issues.length > 0) return { ok: false, issues: checker.issues };
	const doc = value as unknown as RichDocument;
	return { ok: true, doc, plainText: toPlainText(doc) };
}

/** Ids of the images used in a document (for the in-use check of a deleted inline image, D-079). */
export function imageIdsIn(doc: RichDocument | null | undefined): string[] {
	const ids: string[] = [];
	const walk = (nodes: RichNode[] | undefined): void => {
		for (const n of nodes ?? []) {
			if (n.type === 'image' && n.attrs?.attachmentId) ids.push(n.attrs.attachmentId);
			walk(n.content);
		}
	};
	walk(doc?.content);
	return ids;
}
