import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminReferenceController } from '../controllers/AdminReferenceController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const REFERENCE_MANAGE = 'reference.manage';

export function createAdminReferenceRoute(controller: AdminReferenceController, access: AdminAccess): Router {
	const router = Router();
	const guard = access.permission(REFERENCE_MANAGE);
	router.all('/:resource', access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]), (req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.create(req, res) : controller.list(req, res));
	router.all('/:resource/:id', access.method([HTTPMethod.PATCH, HTTPMethod.DELETE]), ...guard, access.json([HTTPMethod.PATCH]), (req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.update(req, res) : controller.remove(req, res));
	return router;
}

/** Organization lookup already owns GET /admin/organizations; this router adds only its write operations. */
export function createAdminOrganizationReferenceWriteRoute(controller: AdminReferenceController, access: AdminAccess): Router {
	const router = Router();
	const guard = access.permission(REFERENCE_MANAGE);
	router.all('/', access.method([HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]), (req: Request, res: Response) => { req.params.resource = 'organizations'; return controller.create(req, res); });
	router.all('/:id', access.method([HTTPMethod.PATCH, HTTPMethod.DELETE]), ...guard, access.json([HTTPMethod.PATCH]), (req: Request, res: Response) => { req.params.resource = 'organizations'; return req.method === HTTPMethod.PATCH ? controller.update(req, res) : controller.remove(req, res); });
	return router;
}
