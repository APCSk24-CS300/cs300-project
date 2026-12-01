import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ManagerLookupController } from '../controllers/ManagerLookupController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

/** Either permission opens the organization lookup: the activity forms and the report scope. */
export const ORGANIZATION_PERMISSIONS = ['activity.manage', 'activity.reports.view'];

/** Own organizations, mounted at /api/v1/manager/organizations. Check order: method, token, account, permission, controller. */
export function createManagerOrganizationsRoute(controller: ManagerLookupController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.anyPermission(ORGANIZATION_PERMISSIONS), (req: Request, res: Response) => controller.organizations(req, res));
	return router;
}

/** Faculties for the eligibility selector, mounted at /api/v1/manager/faculties. */
export function createManagerFacultiesRoute(controller: ManagerLookupController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.permission('activity.manage'), (req: Request, res: Response) => controller.faculties(req, res));
	return router;
}

/** Active categories for the activity form, mounted at /api/v1/manager/categories. */
export function createManagerCategoriesRoute(controller: ManagerLookupController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.permission('activity.manage'), (req: Request, res: Response) => controller.categories(req, res));
	return router;
}

/** Semesters for the activity form, mounted at /api/v1/manager/semesters. */
export function createManagerSemestersRoute(controller: ManagerLookupController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.permission('activity.manage'), (req: Request, res: Response) => controller.semesters(req, res));
	return router;
}
