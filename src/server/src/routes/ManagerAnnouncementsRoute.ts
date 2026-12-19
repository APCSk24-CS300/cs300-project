import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ManagerAnnouncementController } from '../controllers/ManagerAnnouncementController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import { ACTIVITY_MANAGE } from './ManagerActivitiesRoute.ts';

/**
 * Announcements, mounted at /api/v1/manager/activities/:activityId/announcements (UC-19). Check order: method, token, account, permission
 * (`activity.manage`), content type, then the controller, whose service checks the scope, the validation and the state.
 */
export function createManagerAnnouncementsRoute(controller: ManagerAnnouncementController, access: AdminAccess): Router {
	const router: Router = Router({ mergeParams: true });
	const guard = access.permission(ACTIVITY_MANAGE);

	router.all('/',
		access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.create(req, res) : controller.list(req, res)
	);
	router.all('/:announcementId/notifications/retry',
		access.method([HTTPMethod.POST]), ...guard,
		(req: Request, res: Response) => controller.retry(req, res)
	);
	return router;
}
