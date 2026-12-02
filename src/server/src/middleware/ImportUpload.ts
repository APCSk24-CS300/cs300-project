import type { Request } from 'express';
import busboy from 'busboy';

export interface UploadedImport {
	resource: string,
	fileName: string,
	buffer: Buffer
}

export type UploadResult =
	| { kind: 'ok', upload: UploadedImport }
	| { kind: 'invalid', field: string, code: string, message: string }
	| { kind: 'unsupported', message: string };

/**
 * Reads a multipart request with exactly one <code>file</code> part and a <code>resource</code> field, in memory, with a
 * hard size limit enforced while streaming (nothing is written to disk). Any other part is refused.
 *
 * @example <caption>Usage</caption>
 * const result = await readImportUpload(req, 2_097_152);
 */
export function readImportUpload(req: Request, maxBytes: number): Promise<UploadResult> {
	return new Promise(resolve => {
		const type = String(req.headers['content-type'] ?? '');
		if (!type.toLowerCase().startsWith('multipart/form-data')) {
			return resolve({ kind: 'invalid', field: 'file', code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send the file as multipart/form-data' });
		}
		let parser: busboy.Busboy;
		try {
			parser = busboy({ headers: req.headers, limits: { fileSize: maxBytes, files: 1, fields: 4, parts: 6 } });
		} catch {
			return resolve({ kind: 'invalid', field: 'file', code: 'INVALID', message: 'The upload could not be read' });
		}
		let resource = '';
		let fileName = '';
		let chunks: Buffer[] = [];
		let hasFile = false;
		let tooLarge = false;
		let settled = false;
		const finish = (result: UploadResult) => {
			if (settled) return;
			settled = true;
			resolve(result);
		};

		parser.on('field', (name, value) => { if (name === 'resource') resource = value.trim(); });
		parser.on('file', (name, stream, info) => {
			if (name !== 'file' || hasFile) { stream.resume(); return; }
			hasFile = true;
			fileName = info.filename || '';
			stream.on('data', (c: Buffer) => chunks.push(c));
			stream.on('limit', () => { tooLarge = true; chunks = []; });
		});
		parser.on('filesLimit', () => finish({ kind: 'unsupported', message: 'Send one file at a time' }));
		parser.on('error', () => finish({ kind: 'unsupported', message: 'The upload could not be read' }));
		parser.on('close', () => {
			if (tooLarge) return finish({ kind: 'unsupported', message: 'The file is too large' });
			if (!resource) return finish({ kind: 'invalid', field: 'resource', code: 'REQUIRED', message: 'Choose what to import' });
			if (!hasFile || !fileName) return finish({ kind: 'invalid', field: 'file', code: 'REQUIRED', message: 'Choose a CSV or XLSX file' });
			finish({ kind: 'ok', upload: { resource, fileName, buffer: Buffer.concat(chunks) } });
		});
		req.pipe(parser);
	});
}
