import { Router } from 'express';
import { confirmParticipationVersion, type ParticipationReviewController } from '../controllers/ParticipationReviewController.ts';
import { badFunction7Json, parseFunction7Json, privateFunction7Response } from './ManagerAttendanceRoute.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ParticipationVerificationService } from '../services/ParticipationVerificationService.ts';

export function createManagerParticipationReviewRoute(controller: ParticipationReviewController, access: AdminAccess,
	verification?: ParticipationVerificationService): Router {
	const router = Router();
	const guard = [privateFunction7Response, access.method(['GET']), ...access.permission('attendance.record')];
	const activity = '/attendance-result/activities/:activityId';
	if (verification) router.post(activity + '/versions', privateFunction7Response, ...access.permission('attendance.record'),
		access.json(['POST']), parseFunction7Json, confirmParticipationVersion(verification), badFunction7Json);
	router.all('/activities/:activityId/participation-review', ...guard, controller.read);
	router.all(activity + '/proposal', ...guard, controller.proposal);
	router.all(activity + '/versions', ...guard, controller.versions);
	router.all(activity + '/versions/:version', ...guard, controller.version);
	router.all(activity + '/export', ...guard, controller.exportLatest);
	return router;
}
