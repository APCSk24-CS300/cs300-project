import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ManagerAttachmentController } from '../controllers/ManagerAttachmentController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import { ACTIVITY_MANAGE } from './ManagerActivitiesRoute.ts';

/**
 * Attachments, mounted at /api/v1/manager/activities/:activityId/attachments (UC-18, spec 007). Check order: method, token, account,
 * permission (`activity.manage`), then the controller (upload is read from the multipart body), whose service checks the scope, the
 * validation and the state.
 */
export function createManagerAttachmentsRoute(controller: ManagerAttachmentController, access: AdminAccess): Router {
	const router: Router = Router({ mergeParams: true });
	const guard = access.permission(ACTIVITY_MANAGE);

	router.all('/',
		access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard,
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.upload(req, res) : controller.list(req, res)
	);
	router.all('/:attachmentId',
		access.method([HTTPMethod.GET, HTTPMethod.DELETE]), ...guard,
		(req: Request, res: Response) => req.method === HTTPMethod.DELETE ? controller.remove(req, res) : controller.download(req, res)
	);
	return router;
}
