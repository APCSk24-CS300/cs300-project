import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminAiFlagController } from '../controllers/AdminAiFlagController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const AI_FLAGS_REVIEW = 'ai.flags.review';

/** The AI flag review queue, mounted at /api/v1/admin/ai/flags (FR-033, design 7.3). */
export function createAdminAiFlagsRoute(controller: AdminAiFlagController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(AI_FLAGS_REVIEW);

	router.all('/', access.method([HTTPMethod.GET]), ...guard, (req: Request, res: Response) => controller.list(req, res));

	router.all('/:flagId',
		access.method([HTTPMethod.GET, HTTPMethod.PATCH]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.review(req, res) : controller.get(req, res)
	);

	return router;
}
