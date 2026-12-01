import type { Request, Response } from 'express';
import type { ActivityPublicService } from '../services/ActivityPublicService.ts';
import { fail, ok } from '../helper/adminResponses.ts';
import { guarded } from './AdminUserController.ts';

/** HTTP handling for <code>GET /api/v1/activities/{activityId}</code>, the student's read of one activity (spec 007 D-007). */
export class ActivityPublicController {
	private readonly service: ActivityPublicService;

	constructor(service: ActivityPublicService) {
		this.service = service;
	}

	get = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_public_get', async () => {
		const detail = await this.service.get(String(req.params.activityId), String((res.locals.user as { sub: string }).sub));
		if (!detail) return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
		ok(res, detail);
	});
}
