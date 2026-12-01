import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ActivityPublicController } from '../controllers/ActivityPublicController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

/**
 * The student's read of one activity, mounted at /api/v1/activities (spec 007 D-007). Check order: method, token, account (any
 * signed-in, active account; there is no permission), controller. `GET /activities/landing` belongs to another group and is not
 * mounted here: the `landing` segment is never read as an activity id.
 */
export function createActivityPublicRoute(controller: ActivityPublicController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/:activityId', access.method([HTTPMethod.GET]), ...access.authenticated, (req: Request, res: Response, next) => {
		if (req.params.activityId === 'landing') return next('route');
		return controller.get(req, res);
	});
	return router;
}
