import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminConfigController } from '../controllers/AdminConfigController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const CRITERIA_MANAGE = 'criteria.manage';

/** Activity categories, mounted at /api/v1/admin/activity-categories (UC-30). Check order: method, token, account and permission, content type, controller. */
export function createAdminCategoriesRoute(controller: AdminConfigController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(CRITERIA_MANAGE);

	router.all('/',
		access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.createCategory(req, res) : controller.listCategories(req, res)
	);
	router.all('/:categoryId',
		access.method([HTTPMethod.PATCH, HTTPMethod.DELETE]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.updateCategory(req, res) : controller.deactivateCategory(req, res)
	);
	return router;
}

/** Training-score criteria and their policy versions, mounted at /api/v1/admin/score-criteria (UC-30). */
export function createAdminCriteriaRoute(controller: AdminConfigController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(CRITERIA_MANAGE);

	router.all('/',
		access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.createCriterion(req, res) : controller.listCriteria(req, res)
	);
	router.all('/:criteriaId',
		access.method([HTTPMethod.GET, HTTPMethod.PATCH, HTTPMethod.DELETE]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.updateCriterion(req, res)
			: req.method === HTTPMethod.DELETE ? controller.deactivateCriterion(req, res) : controller.getCriterion(req, res)
	);
	router.all('/:criteriaId/policy-versions',
		access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.createPolicyVersion(req, res) : controller.listPolicyVersions(req, res)
	);
	router.all('/:criteriaId/policy-versions/:versionId/activate',
		access.method([HTTPMethod.POST]), ...guard,
		(req: Request, res: Response) => controller.activatePolicyVersion(req, res)
	);
	router.all('/:criteriaId/policy-versions/:versionId/preview',
		access.method([HTTPMethod.POST]), ...guard,
		(req: Request, res: Response) => controller.previewPolicyVersion(req, res)
	);
	return router;
}
