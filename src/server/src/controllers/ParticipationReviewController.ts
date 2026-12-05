import { ok } from '../helper/adminResponses.ts';
import type { ParticipationReviewService } from '../services/ParticipationReviewService.ts';
import { activityParam, function7Handler, pagination, searchParam } from './ManagerAttendanceController.ts';

export class ParticipationReviewController {
	private readonly service: ParticipationReviewService;

	constructor(service: ParticipationReviewService) {
		this.service = service;
	}

	read = function7Handler(async (req, res, actor) => {
		const result = await this.service.read(actor, activityParam(req.params.activityId), pagination(req), searchParam(req));
		res.set('ETag', `"${result.revision}"`);
		ok(res, result);
	});
}
