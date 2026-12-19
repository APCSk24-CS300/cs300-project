import type { Request } from 'express';
import busboy from 'busboy';

export interface UploadedAttachment {
	fileName: string,
	declaredMime: string,
	buffer: Buffer,
	inline: boolean
}

export type AttachmentUploadResult =
	| { kind: 'ok', upload: UploadedAttachment }
	| { kind: 'too_large' }
	| { kind: 'invalid', field: string, code: string, message: string };

/**
 * Reads a multipart request with exactly one <code>file</code> part and an optional <code>inline</code> field, in memory, with a hard size
 * limit enforced while streaming (nothing is written to disk here; the service stores the bytes only after the checks). Any other file part is
 * ignored, a second <code>file</code> is refused.
 *
 * @example <caption>Usage</caption>
 * const result = await readAttachmentUpload(req, 10 * 1024 * 1024);
 */
export function readAttachmentUpload(req: Request, maxBytes: number): Promise<AttachmentUploadResult> {
	return new Promise(resolve => {
		const type = String(req.headers['content-type'] ?? '');
		if (!type.toLowerCase().startsWith('multipart/form-data')) {
			return resolve({ kind: 'invalid', field: 'file', code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send the file as multipart/form-data' });
		}
		let parser: busboy.Busboy;
		try {
			parser = busboy({ headers: req.headers, defParamCharset: 'utf8', limits: { fileSize: maxBytes + 1, files: 2, fields: 4, parts: 6 } });
		} catch {
			return resolve({ kind: 'invalid', field: 'file', code: 'INVALID', message: 'The upload could not be read' });
		}
		let inline = '';
		let fileName = '';
		let declaredMime = '';
		let chunks: Buffer[] = [];
		let hasFile = false;
		let second = false;
		let tooLarge = false;
		let settled = false;
		const finish = (result: AttachmentUploadResult) => {
			if (settled) return;
			settled = true;
			resolve(result);
		};
		parser.on('field', (name, value) => { if (name === 'inline') inline = value.trim().toLowerCase(); });
		parser.on('file', (name, stream, info) => {
			if (name !== 'file') { stream.resume(); return; }
			if (hasFile) { second = true; stream.resume(); return; }
			hasFile = true;
			fileName = info.filename || '';
			declaredMime = (info.mimeType || '').toLowerCase();
			stream.on('data', (c: Buffer) => chunks.push(c));
			stream.on('limit', () => { tooLarge = true; chunks = []; });
		});
		parser.on('error', () => finish({ kind: 'invalid', field: 'file', code: 'INVALID', message: 'The upload could not be read' }));
		parser.on('close', () => {
			// the parser stops one byte past the limit, so a file of exactly `maxBytes` is accepted
			if (tooLarge) return finish({ kind: 'too_large' });
			if (second) return finish({ kind: 'invalid', field: 'file', code: 'TOO_MANY', message: 'Send one file at a time' });
			if (!hasFile || !fileName) return finish({ kind: 'invalid', field: 'file', code: 'REQUIRED', message: 'Choose a file' });
			if (inline !== '' && inline !== 'true' && inline !== 'false') return finish({ kind: 'invalid', field: 'inline', code: 'INVALID_TYPE', message: 'Use true or false' });
			const buffer = Buffer.concat(chunks);
			if (buffer.length > maxBytes) return finish({ kind: 'too_large' });
			finish({ kind: 'ok', upload: { fileName, declaredMime, buffer, inline: inline === 'true' } });
		});
		req.pipe(parser);
	});
}
