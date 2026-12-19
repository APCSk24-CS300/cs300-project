import type { Request, Response } from 'express';
import type { ActivityPublicService } from '../services/ActivityPublicService.ts';
import type { ActivityAttachmentService } from '../services/ActivityAttachmentService.ts';
import { sendAttachment } from './ManagerAttachmentController.ts';
import { fail, ok } from '../helper/adminResponses.ts';
import { guarded } from './AdminUserController.ts';

/** HTTP handling for <code>GET /api/v1/activities/{activityId}</code>, the student's read of one activity (spec 007 D-007). */
export class ActivityPublicController {
	private readonly service: ActivityPublicService;
	private readonly attachments: ActivityAttachmentService;

	constructor(service: ActivityPublicService, attachments: ActivityAttachmentService) {
		this.service = service;
		this.attachments = attachments;
	}

	get = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_public_get', async () => {
		const detail = await this.service.get(String(req.params.activityId), String((res.locals.user as { sub: string }).sub));
		if (!detail) return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
		ok(res, detail);
	});

	download = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_public_attachment', async () => {
		const found = await this.service.attachment(String(req.params.activityId), String(req.params.attachmentId), String((res.locals.user as { sub: string }).sub));
		const out = await this.attachments.read(found);
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This file does not exist');
		sendAttachment(res, out);
	});
}
