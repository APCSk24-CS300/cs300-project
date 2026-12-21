import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ReferenceDataController } from '../controllers/ReferenceDataController.ts';
import type { SimpleEntity } from '../types/ReferenceData.ts';
import ValidatorMiddleware from '../middleware/ValidatorMiddleware.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const REFERENCE_MANAGE = 'reference.manage';

/** Collection (GET, POST) and item (PATCH, DELETE) routes of one simple entity. */
function simple(router: Router, controller: ReferenceDataController, access: AdminAccess, path: string, entity: SimpleEntity, idParam: string): void {
	const guard = access.permission(REFERENCE_MANAGE);
	router.all(path, access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.create(entity)(req, res) : controller.list(entity)(req, res));
	router.all(`${path}/:${idParam}`, access.method([HTTPMethod.PATCH, HTTPMethod.DELETE]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.update(entity, idParam)(req, res) : controller.remove(entity, idParam)(req, res));
}

/**
 * Admin reference data (specs/011), mounted at /api/v1/admin. Check order: method, token, account and permission
 * <code>reference.manage</code>, content type, controller.
 */
export function createAdminReferenceDataRoute(controller: ReferenceDataController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(REFERENCE_MANAGE);
	simple(router, controller, access, '/programs', 'program', 'programId');
	simple(router, controller, access, '/academic-years', 'academicYear', 'academicYearId');
	simple(router, controller, access, '/campuses', 'campus', 'campusId');
	simple(router, controller, access, '/buildings', 'building', 'buildingId');
	simple(router, controller, access, '/rooms', 'room', 'roomId');

	router.all('/term-calendars', access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.create('calendar')(req, res) : controller.list('calendar')(req, res));
	router.all('/term-calendars/:calendarId/next-year-draft', access.method([HTTPMethod.GET]), ...guard, controller.nextYearDraft);
	router.all('/term-calendars/:calendarId', access.method([HTTPMethod.GET, HTTPMethod.PATCH, HTTPMethod.DELETE]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.GET ? controller.getCalendar(req, res)
			: req.method === HTTPMethod.PATCH ? controller.update('calendar', 'calendarId')(req, res) : controller.remove('calendar', 'calendarId')(req, res));

	router.all('/terms', access.method([HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]), controller.createTerm);
	router.all('/terms/:termId', access.method([HTTPMethod.PATCH, HTTPMethod.DELETE]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.updateTerm(req, res) : controller.deleteTerm(req, res));

	router.all('/program-calendars', access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.createMapping(req, res) : controller.listMappings(req, res));
	router.all('/program-calendars/:programCalendarId', access.method([HTTPMethod.PATCH, HTTPMethod.DELETE]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.updateMapping(req, res) : controller.deleteMapping(req, res));
	return router;
}

/** Organization writes (specs/011), next to the organization list and memberships at /api/v1/admin/organizations. */
export function createAdminOrganizationWritesRoute(controller: ReferenceDataController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/:organizationId', access.method([HTTPMethod.PATCH, HTTPMethod.DELETE]), ...access.permission(REFERENCE_MANAGE), access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.update('organization', 'organizationId')(req, res) : controller.remove('organization', 'organizationId')(req, res));
	return router;
}

/** Read-only lookups for any signed-in account, mounted at /api/v1/lookups. */
export function createLookupsRoute(controller: ReferenceDataController): Router {
	const router: Router = Router();
	const guard = [ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ValidatorMiddleware.validateContractAccessToken];
	router.all('/programs', ...guard, controller.lookupPrograms);
	router.all('/locations', ...guard, controller.lookupLocations);
	router.all('/organizations', ...guard, controller.lookupOrganizations);
	router.all('/my-terms', ...guard, controller.lookupMyTerms);
	return router;
}
