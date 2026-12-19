import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminImportController } from '../controllers/AdminImportController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

/**
 * Two-step CSV/XLSX import, mounted at /api/v1/admin/imports (UC-29, UC-30). Check order: method → token → account →
 * controller (which reads the upload or the session and then checks the permission of the import's resource).
 */
export function createAdminImportsRoute(controller: AdminImportController, access: AdminAccess): Router {
	const router: Router = Router();

	router.all('/',
		access.method([HTTPMethod.POST]), ...access.authenticated,
		(req: Request, res: Response) => controller.create(req, res)
	);

	router.all('/:importId',
		access.method([HTTPMethod.GET, HTTPMethod.DELETE]), ...access.authenticated,
		(req: Request, res: Response) => req.method === HTTPMethod.DELETE ? controller.cancel(req, res) : controller.get(req, res)
	);

	router.all('/:importId/confirm',
		access.method([HTTPMethod.POST]), ...access.authenticated,
		(req: Request, res: Response) => controller.confirm(req, res)
	);

	return router;
}
