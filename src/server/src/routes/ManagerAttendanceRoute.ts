import { json, Router, type ErrorRequestHandler, type RequestHandler } from 'express';
import { fail } from '../helper/adminResponses.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ManagerAttendanceController } from '../controllers/ManagerAttendanceController.ts';

export const privateFunction7Response: RequestHandler = (_req, res, next) => {
	res.set('Cache-Control', 'no-store');
	next();
};

const parseJson = json({ limit: '256kb' });
const badJson: ErrorRequestHandler = (error, _req, res, _next) => {
	const status = error.status === 413 || error.status === 415 ? error.status : 400;
	fail(res, status, status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'VALIDATION_FAILED',
		status === 413 ? 'The JSON body is too large' : 'Send a valid JSON body');
};

export function createManagerAttendanceRoute(controller: ManagerAttendanceController, access: AdminAccess): Router {
	const router = Router();
	const guard = access.permission('attendance.record');
	router.all('/activities/:activityId/sessions/:sessionId/attendance', privateFunction7Response, access.method(['GET']), ...guard, controller.roster);
	router.all('/activities/:activityId/sessions/:sessionId/attendance/previews', privateFunction7Response, access.method(['POST']), ...guard, parseJson, controller.create, badJson);
	const handlePreview: RequestHandler = (req, res, next) => {
		const handle = req.method === 'PATCH' ? controller.repair : req.method === 'DELETE' ? controller.cancel : controller.get;
		return handle(req, res, next);
	};
	router.all('/attendance-previews/:previewId', privateFunction7Response, access.method(['GET', 'PATCH', 'DELETE']),
		...guard, access.json(['PATCH']), parseJson, handlePreview, badJson);
	router.all('/attendance-previews/:previewId/confirm', privateFunction7Response, access.method(['POST']), ...guard, access.json(['POST']), parseJson, controller.confirm, badJson);
	return router;
}
