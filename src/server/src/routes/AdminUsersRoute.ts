import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminUserController } from '../controllers/AdminUserController.ts';
import type { AccountPermissionController } from '../controllers/AccountPermissionController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const USERS_MANAGE = 'users.manage';

/**
 * User accounts, mounted at /api/v1/admin/users (UC-29). Check order: method → token → account and permission →
 * content type (POST, PATCH, PUT) → controller. Contract: docs/api/openapi.yaml.
 */
export function createAdminUsersRoute(controller: AdminUserController, access: AdminAccess, permissions: AccountPermissionController): Router {
	const router: Router = Router();
	const guard = access.permission(USERS_MANAGE);

	router.all('/',
		access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.create(req, res) : controller.list(req, res)
	);

	router.all('/:userId',
		access.method([HTTPMethod.GET, HTTPMethod.PATCH]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => req.method === HTTPMethod.PATCH ? controller.update(req, res) : controller.get(req, res)
	);

	router.route('/:userId/permissions')
		.all(access.method([HTTPMethod.GET, HTTPMethod.PUT]))
		.get(...access.anyPermission([USERS_MANAGE, 'roles.manage']), (req: Request, res: Response) => permissions.get(req, res))
		.put(...access.permission('roles.manage'), access.json([HTTPMethod.PUT]), (req: Request, res: Response) => permissions.replace(req, res));

	router.all('/:userId/role',
		access.method([HTTPMethod.PUT]), ...guard, access.json([HTTPMethod.PUT]),
		(req: Request, res: Response) => controller.changeRole(req, res)
	);

	router.all('/:userId/temporary-password',
		access.method([HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => controller.reissuePassword(req, res)
	);

	router.all('/:userId/status',
		access.method([HTTPMethod.PATCH]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => controller.changeStatus(req, res)
	);

	return router;
}

/** Faculty list for the account forms, mounted at /api/v1/admin/faculties. */
export function createAdminFacultiesRoute(controller: AdminUserController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.permission(USERS_MANAGE), (req: Request, res: Response) => controller.faculties(req, res));
	return router;
}
