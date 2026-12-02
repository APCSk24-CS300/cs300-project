import type { Request, Response } from 'express';
import type { ActivityAttachmentService, DownloadResult } from '../services/ActivityAttachmentService.ts';
import { contentDisposition, MAX_ATTACHMENT_BYTES } from '../helper/fileSignature.ts';
import { fail, ok } from '../helper/adminResponses.ts';
import { readAttachmentUpload } from '../middleware/AttachmentUpload.ts';
import { guarded } from './AdminUserController.ts';

const actorOf = (res: Response) => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });

/** Sends a stored file with the headers of D-052: always a download, never sniffed, never cached. */
export function sendAttachment(res: Response, out: Extract<DownloadResult, { kind: 'ok' }>): void {
	res.set({
		'Content-Type': out.attachment.mimeType,
		'Content-Disposition': contentDisposition(out.attachment.fileName),
		'Content-Length': String(out.bytes.length),
		'X-Content-Type-Options': 'nosniff',
		'Cache-Control': 'private, no-store'
	});
	res.status(200).send(out.bytes);
}

/**
 * HTTP handling for the attachments of an activity (UC-18, spec 007), mounted at
 * <code>/api/v1/manager/activities/:activityId/attachments</code> (permission <code>activity.manage</code>).
 */
export class ManagerAttachmentController {
	private readonly service: ActivityAttachmentService;

	constructor(service: ActivityAttachmentService) {
		this.service = service;
	}

	list = (req: Request, res: Response): Promise<void> => guarded(res, 'attachment_list', async () => {
		const out = await this.service.list(String(req.params.activityId), actorOf(res));
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
		ok(res, { files: out.files, inlineImages: out.inlineImages });
	});

	upload = (req: Request, res: Response): Promise<void> => guarded(res, 'attachment_upload', async () => {
		// scope first: a caller outside the scope is turned away before a 10 MB body is read
		const scope = await this.service.authorizeWrite(String(req.params.activityId), actorOf(res));
		if (scope.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
		if (scope.kind === 'forbidden') return fail(res, 403, 'FORBIDDEN', 'You do not have permission to perform this operation.');
		const read = await readAttachmentUpload(req, MAX_ATTACHMENT_BYTES);
		if (read.kind === 'too_large') return fail(res, 413, 'FILE_TOO_LARGE', 'The file is over 10 MB');
		if (read.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: read.field, code: read.code, message: read.message }]);
		const out = await this.service.upload(String(req.params.activityId), read.upload, actorOf(res));
		switch (out.kind) {
			case 'ok': return ok(res, out.attachment, 201);
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
			case 'forbidden': return fail(res, 403, 'FORBIDDEN', 'You do not have permission to perform this operation.');
			case 'unsupported': return fail(res, 400, 'UNSUPPORTED_FILE', out.message);
			case 'invalid': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
			case 'closed': return fail(res, 409, 'INVALID_STATE', `A ${out.status} activity can no longer get new files`);
			case 'limit': return fail(res, 409, 'ATTACHMENT_LIMIT', `An activity holds at most ${out.max} ${out.what}`);
		}
	});

	download = (req: Request, res: Response): Promise<void> => guarded(res, 'attachment_download', async () => {
		const out = await this.service.download(String(req.params.activityId), String(req.params.attachmentId), actorOf(res));
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This file does not exist');
		sendAttachment(res, out);
	});

	remove = (req: Request, res: Response): Promise<void> => guarded(res, 'attachment_delete', async () => {
		const out = await this.service.remove(String(req.params.activityId), String(req.params.attachmentId), actorOf(res));
		switch (out.kind) {
			case 'ok': return void res.status(204).end();
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This file does not exist');
			case 'forbidden': return fail(res, 403, 'FORBIDDEN', 'You do not have permission to perform this operation.');
			case 'closed': return fail(res, 409, 'INVALID_STATE', `A ${out.status} activity can no longer change its files`);
			case 'in_use': return fail(res, 409, 'ATTACHMENT_IN_USE', `This image is used in ${out.where}; remove it from the text first`);
		}
	});
}
