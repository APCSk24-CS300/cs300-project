import { Router } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ManagerExportController } from '../controllers/ManagerExportController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import { ACTIVITY_REPORTS_VIEW } from './ManagerReportsRoute.ts';

/** Report export, mounted at /api/v1/manager/reports (UC-20 A6/A7). The same permission and scope checks as the screen. */
export function createManagerExportRoute(controller: ManagerExportController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(ACTIVITY_REPORTS_VIEW);
	router.all('/activities/export', access.method([HTTPMethod.GET]), ...guard, controller.area('activities'));
	router.all('/registrations/export', access.method([HTTPMethod.GET]), ...guard, controller.area('registrations'));
	router.all('/training-scores/export', access.method([HTTPMethod.GET]), ...guard, controller.area('training-scores'));
	return router;
}
