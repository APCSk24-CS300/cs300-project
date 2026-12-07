import { json, Router, type ErrorRequestHandler, type RequestHandler } from 'express';
import { fail } from '../helper/adminResponses.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AttendanceListController } from '../controllers/AttendanceListController.ts';
import type { ManagerAttendanceController } from '../controllers/ManagerAttendanceController.ts';

export const privateFunction7Response: RequestHandler = (_req, res, next) => {
	res.set('Cache-Control', 'no-store');
	next();
};

export const parseFunction7Json = json({ limit: '256kb' });
export const badFunction7Json: ErrorRequestHandler = (error, _req, res, _next) => {
	const status = error.status === 413 || error.status === 415 ? error.status : 400;
	fail(res, status, status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'VALIDATION_FAILED',
		status === 413 ? 'The JSON body is too large' : 'Send a valid JSON body');
};

export function createManagerAttendanceRoute(controller: ManagerAttendanceController, access: AdminAccess): Router {
	const router = Router();
	const guard = access.permission('attendance.record');
	router.all('/activities/:activityId/sessions/:sessionId/attendance', privateFunction7Response, access.method(['GET']), ...guard, controller.roster);
	router.all('/activities/:activityId/sessions/:sessionId/attendance/previews', privateFunction7Response, access.method(['POST']), ...guard, controller.retireSessionWriter);
	const handlePreview: RequestHandler = (req, res, next) => {
		const handle = req.method === 'PATCH' ? controller.retirePreviewWriter : req.method === 'DELETE' ? controller.cancel : controller.get;
		return handle(req, res, next);
	};
	router.all('/attendance-previews/:previewId', privateFunction7Response, access.method(['GET', 'PATCH', 'DELETE']),
		...guard, handlePreview);
	router.all('/attendance-previews/:previewId/confirm', privateFunction7Response, access.method(['POST']), ...guard, controller.retirePreviewWriter);
	return router;
}

export function createAttendanceListRoute(controller: AttendanceListController, access: AdminAccess): Router {
	const router = Router();
	const guard = [privateFunction7Response, ...access.permission('attendance.record')];
	const base = '/attendance-result';
	const activity = base + '/activities/:activityId';
	const session = activity + '/sessions/:sessionId';
	const draft = base + '/previews/:previewId';
	router.all(base + '/activities', access.method(['GET']), ...guard, controller.list);
	router.all(activity, access.method(['GET']), ...guard, controller.detail);
	router.all(activity + '/history', access.method(['GET']), ...guard, controller.history);
	router.all(session, access.method(['GET']), ...guard, controller.session);
	router.all(session + '/previews', access.method(['POST']), ...guard, parseFunction7Json, controller.create, badFunction7Json);
	router.all(session + '/delete-list', access.method(['POST']), ...guard, access.json(['POST']), parseFunction7Json, controller.delete, badFunction7Json);
	const handleDraft: RequestHandler = (req, res, next) =>
		(req.method === 'PATCH' ? controller.update : req.method === 'DELETE' ? controller.cancel : controller.get)(req, res, next);
	router.all(draft, access.method(['GET', 'PATCH', 'DELETE']), ...guard, access.json(['PATCH']), parseFunction7Json, handleDraft, badFunction7Json);
	router.all(draft + '/confirm', access.method(['POST']), ...guard, access.json(['POST']), parseFunction7Json, controller.confirm, badFunction7Json);
	return router;
}
