import type { Request, Response } from 'express';
import type { ManagerAnnouncementService } from '../services/ManagerAnnouncementService.ts';
import { fail, ok, paged } from '../helper/adminResponses.ts';
import { guarded } from './AdminUserController.ts';

const actorOf = (res: Response) => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });

/** HTTP handling for activity announcements (UC-19), mounted at <code>/api/v1/manager/activities/{activityId}/announcements</code>. */
export class ManagerAnnouncementController {
	private readonly service: ManagerAnnouncementService;

	constructor(service: ManagerAnnouncementService) {
		this.service = service;
	}

	list = (req: Request, res: Response): Promise<void> => guarded(res, 'announcement_list', async () => {
		const out = await this.service.list(String(req.params.activityId), req.query as Record<string, unknown>, actorOf(res));
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, paged(out.items, out.page, out.limit, out.total));
	});

	create = (req: Request, res: Response): Promise<void> => guarded(res, 'announcement_create', async () => {
		const out = await this.service.create(String(req.params.activityId), req.body, actorOf(res));
		switch (out.kind) {
			case 'ok': return ok(res, { announcement: out.announcement, notifications: out.notifications }, 201);
			case 'invalid': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
			case 'forbidden': return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
			case 'unavailable': return fail(res, 409, 'ACTIVITY_UNAVAILABLE', `A ${out.status} activity cannot get announcements; only published or ongoing activities can`);
		}
	});

	retry = (req: Request, res: Response): Promise<void> => guarded(res, 'announcement_retry', async () => {
		const out = await this.service.retry(String(req.params.activityId), String(req.params.announcementId), actorOf(res));
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This announcement does not exist');
		if (out.kind === 'forbidden') return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		ok(res, out.notifications);
	});
}
