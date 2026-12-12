import { Router } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ManagerReportController } from '../controllers/ManagerReportController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const ACTIVITY_REPORTS_VIEW = 'activity.reports.view';

/** Activity reports, mounted at /api/v1/manager/reports (UC-20). Check order: method, token, account, permission, then the controller (scope, validation). */
export function createManagerReportsRoute(controller: ManagerReportController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(ACTIVITY_REPORTS_VIEW);
	router.all('/activities', access.method([HTTPMethod.GET]), ...guard, controller.area('activities'));
	router.all('/registrations', access.method([HTTPMethod.GET]), ...guard, controller.area('registrations'));
	router.all('/training-scores', access.method([HTTPMethod.GET]), ...guard, controller.area('training-scores'));
	return router;
}
