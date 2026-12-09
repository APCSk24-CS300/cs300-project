import busboy from 'busboy';
import { Router, type Request } from 'express';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fail } from '../helper/adminResponses.ts';
import { MAX_ATTACHMENT_BYTES } from '../helper/fileSignature.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import { RequestError, requestUnavailable } from '../middleware/RequireRequestAccess.ts';
import { requestEvidenceTarget, type RequestEvidenceService } from '../services/RequestEvidenceService.ts';

const uploadFields = new Set(['operation', 'draftKey', 'requestId', 'promptId']);
const maxBody = MAX_ATTACHMENT_BYTES + 64 * 1024;
const invalidMultipart = () => new RequestError(400, 'VALIDATION_FAILED', 'Send one file with valid upload context');

async function readUpload(req: Request) {
	if (req.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'multipart/form-data') {
		throw new RequestError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the file as multipart/form-data');
	}
	const tooLarge = new RequestError(413, 'FILE_TOO_LARGE', 'Choose a file of 10 MB or less');
	if (Number(req.get('content-length')) > maxBody) throw tooLarge;
	let parser: busboy.Busboy;
	try {
		parser = busboy({ headers: req.headers, defParamCharset: 'utf8',
			limits: { files: 1, fileSize: MAX_ATTACHMENT_BYTES + 1, fields: 4, fieldSize: 1024, parts: 6 } });
	} catch { throw invalidMultipart(); }
	let failure: RequestError | undefined;
	let size = 0;
	let file: { fileName: string; declaredMime: string } | undefined;
	const fields: Record<string, string> = Object.create(null);
	const chunks: Buffer[] = [];
	parser.on('file', (name, stream, info) => {
		if (name !== 'file' || file) failure ??= invalidMultipart();
		file = { fileName: info.filename ?? '', declaredMime: info.mimeType };
		stream.on('data', (chunk: Buffer) => { if (!failure) chunks.push(chunk); });
		stream.on('limit', () => { failure = tooLarge; });
		stream.on('error', () => { failure ??= invalidMultipart(); });
	});
	parser.on('field', (name, value, info) => {
		if (!uploadFields.has(name) || Object.hasOwn(fields, name) || info.valueTruncated || info.nameTruncated) {
			failure ??= invalidMultipart();
		} else fields[name] = value;
	});
	for (const event of ['filesLimit', 'fieldsLimit', 'partsLimit']) parser.on(event, () => { failure ??= invalidMultipart(); });
	const counter = new Transform({
		transform(chunk: Buffer, _encoding, callback) {
			size += chunk.length;
			if (size > maxBody) {
				failure = tooLarge;
				return callback(tooLarge);
			}
			callback(null, chunk);
		},
	});
	// Keep the request stream outside pipeline so a parsing error can still produce a canonical response.
	const abort = () => counter.destroy(invalidMultipart());
	req.once('aborted', abort);
	req.once('error', abort);
	try {
		const finished = pipeline(counter, parser);
		req.pipe(counter);
		await finished;
	} catch { throw failure ?? invalidMultipart(); }
	finally {
		req.unpipe(counter);
		req.off('aborted', abort);
		req.off('error', abort);
		if (!req.readableEnded && !req.destroyed) req.resume();
	}
	if (failure) throw failure;
	if (!file || !file.fileName) throw invalidMultipart();
	return { target: requestEvidenceTarget(fields), upload: { ...file, bytes: Buffer.concat(chunks) } };
}

/** Mount only when the deployment has an authorized storage and runtime contract. */
export function createRequestEvidenceRoute(service: RequestEvidenceService | undefined,
	access: Pick<AdminAccess, 'method' | 'permission'>, createOnly = false) {
	const router = Router();
	router.all('/evidence-uploads', (_req, res, next) => {
		res.set('Cache-Control', 'private, no-store');
		next();
	}, access.method(['POST']), ...access.permission('appeal.submit'), async (req, res) => {
		try {
			const evidence = service ?? requestUnavailable();
			const key = req.get('Idempotency-Key');
			if (!key?.trim()) throw new RequestError(428, 'PRECONDITION_REQUIRED', 'Supply an idempotency key');
			const { target, upload } = await readUpload(req);
			if (createOnly && target.operation !== 'create') requestUnavailable();
			const result = await evidence.stage((res.locals.user as { sub: string }).sub, target, key, upload);
			res.status(201).json({ success: true, data: result });
		} catch (error) {
			if (error instanceof RequestError) return fail(res, error.status, error.code, error.message);
			return fail(res, 500, 'INTERNAL_ERROR', 'The evidence upload could not be recorded');
		}
	});
	return router;
}
