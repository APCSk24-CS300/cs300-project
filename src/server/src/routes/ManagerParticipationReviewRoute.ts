import { Router } from 'express';
import type { ParticipationReviewController } from '../controllers/ParticipationReviewController.ts';
import { privateFunction7Response } from './ManagerAttendanceRoute.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';

export function createManagerParticipationReviewRoute(controller: ParticipationReviewController, access: AdminAccess): Router {
	const router = Router();
	router.all('/activities/:activityId/participation-review', privateFunction7Response, access.method(['GET']),
		...access.permission('attendance.record'), controller.read);
	return router;
}
