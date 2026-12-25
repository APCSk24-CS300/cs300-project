import { Router } from 'express';
import { confirmParticipationVersion, type ParticipationReviewController } from '../controllers/ParticipationReviewController.ts';
import { badFunction7Json, parseFunction7Json, privateFunction7Response } from './ManagerAttendanceRoute.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ParticipationVerificationService } from '../services/ParticipationVerificationService.ts';
import type { ActivityPolicyPublisher } from '../services/ActivityPolicyPublisher.ts';
import { activityParam, function7Handler } from '../controllers/ManagerAttendanceController.ts';
import { Function7Error } from '../services/Function7Access.ts';
import { ok } from '../helper/adminResponses.ts';

export function createManagerParticipationReviewRoute(controller: ParticipationReviewController, access: AdminAccess,
	verification?: ParticipationVerificationService, publication?: ActivityPolicyPublisher): Router {
	const router = Router();
	const guard = [privateFunction7Response, access.method(['GET']), ...access.permission('attendance.record')];
	const activity = '/attendance-result/activities/:activityId';
	if (verification) router.post(activity + '/versions', privateFunction7Response, ...access.permission('attendance.record'),
		access.json(['POST']), parseFunction7Json, confirmParticipationVersion(verification), badFunction7Json);
	if (publication) router.get('/activities/:activityId/training-policy', privateFunction7Response, ...access.permission('activity.manage'),
		function7Handler(async (req, res, actor) => {
			ok(res, await publication.options(actor, activityParam(req.params.activityId)));
		}));
	if (publication) router.post('/activities/:activityId/training-policy', privateFunction7Response, ...access.permission('activity.manage'),
		access.json(['POST']), parseFunction7Json, function7Handler(async () => {
			throw new Function7Error(409, 'INVALID_STATE', 'Scoring must be bound in the Activity publication transaction');
		}), badFunction7Json);
	router.all('/activities/:activityId/participation-review', ...guard, controller.read);
	router.all(activity + '/proposal', ...guard, controller.proposal);
	router.all(activity + '/versions', ...guard, controller.versions);
	router.all(activity + '/versions/:version', ...guard, controller.version);
	router.all(activity + '/export', ...guard, controller.exportLatest);
	return router;
}
