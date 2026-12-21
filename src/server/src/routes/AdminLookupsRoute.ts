import { Router } from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminLookupController } from '../controllers/AdminLookupController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

/** Either permission opens the semester lookup: the rule form (criteria) and the report filters (reports). */
export const SEMESTER_LOOKUP_PERMISSIONS = ['criteria.manage', 'reports.view'];
/** Either permission opens the organization lookup: the report filters (reports) and account administration (users). */
export const ORGANIZATION_LOOKUP_PERMISSIONS = ['users.manage', 'reports.view', 'reference.manage'];

/** Semester lookup, mounted at /api/v1/admin/semesters. Check order: method, token, account and permission, controller. */
export function createAdminSemestersRoute(controller: AdminLookupController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.anyPermission(SEMESTER_LOOKUP_PERMISSIONS), (req: Request, res: Response) => controller.semesters(req, res));
	return router;
}

/**
 * Organization list, mounted at /api/v1/admin/organizations. POST (create, specs/011) needs reference.manage and goes to
 * <code>create</code> when given; the list keeps its own permissions.
 */
export function createAdminOrganizationsRoute(controller: AdminLookupController, access: AdminAccess, create?: (req: Request, res: Response) => Promise<void>): Router {
	const router: Router = Router();
	const list = access.anyPermission(ORGANIZATION_LOOKUP_PERMISSIONS);
	const write = access.permission('reference.manage');
	router.all('/', access.method(create ? [HTTPMethod.GET, HTTPMethod.POST] : [HTTPMethod.GET]),
		(req: Request, res: Response, next) => (req.method === HTTPMethod.POST ? runAll(write, req, res, next) : runAll(list, req, res, next)),
		access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST && create ? create(req, res) : controller.organizations(req, res));
	return router;
}

/** Runs a middleware chain inline, then continues with <code>next</code>. */
function runAll(chain: RequestHandler[], req: Request, res: Response, next: NextFunction): void {
	const step = (i: number): void => {
		if (i >= chain.length) return next();
		chain[i](req, res, (err?: unknown) => (err ? next(err) : step(i + 1)));
	};
	step(0);
}
