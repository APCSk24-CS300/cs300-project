import type { Request } from 'express';
import busboy from 'busboy';

export const ATTENDANCE_UPLOAD_FIELDS = { intent: (value: string) => value === 'record' || value === 'correct' };
export const NON_ACTIVITY_UPLOAD_FIELDS = {
	facultyId: (value: string) => /^[A-Za-z0-9_-]{1,64}$/.test(value),
	semesterId: (value: string) => /^[1-9][0-9]{0,9}$/.test(value) && Number(value) <= 2147483647,
};

export interface UploadedImport {
	resource: string,
	fileName: string,
	buffer: Buffer,
	metadata?: Record<string, string>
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
export function readImportUpload(req: Request, maxBytes: number, metadataFields?: Readonly<Record<string, (value: string) => boolean>>): Promise<UploadResult> {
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
		const metadata: Record<string, string> = Object.create(null);
		let invalidMetadata = false;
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

		parser.on('field', (name, value, info) => {
			if (!metadataFields) {
				if (name === 'resource') resource = value.trim();
				return;
			}
			if (info.valueTruncated || info.nameTruncated || !Object.hasOwn(metadataFields, name)
				|| Object.hasOwn(metadata, name) || !metadataFields[name](value.trim())) {
				invalidMetadata = true;
				return;
			}
			metadata[name] = value.trim();
		});
		if (metadataFields) {
			parser.on('fieldsLimit', () => { invalidMetadata = true; });
			parser.on('partsLimit', () => { invalidMetadata = true; });
		}
		parser.on('file', (name, stream, info) => {
			if (name !== 'file' || hasFile) {
				if (metadataFields) invalidMetadata = true;
				stream.resume();
				return;
			}
			hasFile = true;
			fileName = info.filename || '';
			stream.on('data', (c: Buffer) => chunks.push(c));
			stream.on('limit', () => { tooLarge = true; chunks = []; });
		});
		parser.on('filesLimit', () => finish({ kind: 'unsupported', message: 'Send one file at a time' }));
		parser.on('error', () => finish({ kind: 'unsupported', message: 'The upload could not be read' }));
		parser.on('close', () => {
			if (tooLarge) return finish({ kind: 'unsupported', message: 'The file is too large' });
			if (metadataFields && (invalidMetadata || Object.keys(metadataFields).some(name => !Object.hasOwn(metadata, name)))) {
				return finish({ kind: 'invalid', field: 'metadata', code: 'INVALID', message: 'Supply each required upload field exactly once' });
			}
			if (!metadataFields && !resource) return finish({ kind: 'invalid', field: 'resource', code: 'REQUIRED', message: 'Choose what to import' });
			if (!hasFile || !fileName) return finish({ kind: 'invalid', field: 'file', code: 'REQUIRED', message: 'Choose a CSV or XLSX file' });
			finish({ kind: 'ok', upload: { resource, fileName, buffer: Buffer.concat(chunks), ...(metadataFields ? { metadata } : {}) } });
		});
		req.once('aborted', () => {
			parser.destroy();
			finish({ kind: 'unsupported', message: 'The upload was interrupted' });
		});
		req.pipe(parser);
	});
}
