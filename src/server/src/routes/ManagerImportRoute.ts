import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ManagerImportController } from '../controllers/ManagerImportController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import { ACTIVITY_MANAGE } from './ManagerActivitiesRoute.ts';

/**
 * The manager's activity import, mounted at /api/v1/manager/imports (UC-18 A11, D-015). Check order: method, token, account,
 * permission (`activity.manage`), then the controller, which reads the upload and answers 404 for a session the caller did not create.
 */
export function createManagerImportRoute(controller: ManagerImportController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(ACTIVITY_MANAGE);

	router.all('/',
		access.method([HTTPMethod.POST]), ...guard,
		(req: Request, res: Response) => controller.create(req, res)
	);
	router.all('/templates/activities',
		access.method([HTTPMethod.GET]), ...guard,
		(req: Request, res: Response) => controller.template(req, res)
	);
	router.all('/:importId',
		access.method([HTTPMethod.GET, HTTPMethod.DELETE]), ...guard,
		(req: Request, res: Response) => req.method === HTTPMethod.DELETE ? controller.cancel(req, res) : controller.get(req, res)
	);
	router.all('/:importId/confirm',
		access.method([HTTPMethod.POST]), ...guard,
		(req: Request, res: Response) => controller.confirm(req, res)
	);
	return router;
}
