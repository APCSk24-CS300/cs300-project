import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ManagerActivityController } from '../controllers/ManagerActivityController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const ACTIVITY_MANAGE = 'activity.manage';

/**
 * Manager activities, mounted at /api/v1/manager/activities (UC-18). Check order: method, token, account, permission
 * (`activity.manage`), content type, then the controller, whose service checks the scope (organization, ActivityManage link),
 * the validation and the state.
 */
export function createManagerActivitiesRoute(controller: ManagerActivityController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(ACTIVITY_MANAGE);

	router.all('/',
		access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.create(req, res) : controller.list(req, res)
	);
	router.all('/:activityId',
		access.method([HTTPMethod.GET, HTTPMethod.PATCH]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.update(req, res) : controller.get(req, res)
	);
	router.all('/:activityId/history',
		access.method([HTTPMethod.GET]), ...guard,
		(req: Request, res: Response) => controller.history(req, res)
	);
	router.all('/:activityId/publish',
		access.method([HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => controller.publish(req, res)
	);
	router.all('/:activityId/transitions',
		access.method([HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => controller.transition(req, res)
	);
	return router;
}
