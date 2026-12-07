import { Router } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { StudentParticipationController } from '../controllers/StudentParticipationController.ts';
import { privateFunction7Response } from './ManagerAttendanceRoute.ts';

export function createStudentParticipationRoute(controller: StudentParticipationController, access: AdminAccess): Router {
	const router = Router();
	const read = [privateFunction7Response, access.method(['GET']), ...access.authenticated];
	router.all('/participation/me', ...read, controller.list);
	router.all('/participation/me/:registrationId', ...read, controller.detail);
	router.all('/training-scores/me/semesters', ...read, controller.semesters);
	return router;
}
