import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminLookupController } from '../controllers/AdminLookupController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

/** Either permission opens the semester lookup: the rule form (criteria) and the report filters (reports). */
export const SEMESTER_LOOKUP_PERMISSIONS = ['criteria.manage', 'reports.view'];
/** Either permission opens the organization lookup: the report filters (reports) and account administration (users). */
export const ORGANIZATION_LOOKUP_PERMISSIONS = ['users.manage', 'reports.view'];

/** Semester lookup, mounted at /api/v1/admin/semesters. Check order: method, token, account and permission, controller. */
export function createAdminSemestersRoute(controller: AdminLookupController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.anyPermission(SEMESTER_LOOKUP_PERMISSIONS), (req: Request, res: Response) => controller.semesters(req, res));
	return router;
}

/** Organization lookup (read-only), mounted at /api/v1/admin/organizations. */
export function createAdminOrganizationsRoute(controller: AdminLookupController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.anyPermission(ORGANIZATION_LOOKUP_PERMISSIONS), (req: Request, res: Response) => controller.organizations(req, res));
	return router;
}
