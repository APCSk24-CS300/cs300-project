import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminReportController } from '../controllers/AdminReportController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const REPORTS_VIEW = 'reports.view';

/** System reports, mounted at /api/v1/admin/reports (UC-31). Check order: method, token, account and permission, controller. */
export function createAdminReportsRoute(controller: AdminReportController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(REPORTS_VIEW);
	const get = [access.method([HTTPMethod.GET]), ...guard];

	router.all('/overview', ...get, (req: Request, res: Response) => controller.overview(req, res));
	router.all('/activities', ...get, (req: Request, res: Response) => controller.activities(req, res));
	router.all('/registrations', ...get, (req: Request, res: Response) => controller.registrations(req, res));
	router.all('/training-scores', ...get, (req: Request, res: Response) => controller.trainingScores(req, res));
	return router;
}
