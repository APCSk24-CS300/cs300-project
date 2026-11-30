import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminAuditController, AdminRoleController } from '../controllers/AdminRoleController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const ROLES_MANAGE = 'roles.manage';
export const AUDIT_READ = 'audit.read';

/** Roles and their permissions, mounted at /api/v1/admin/roles (UC-29). */
export function createAdminRolesRoute(controller: AdminRoleController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(ROLES_MANAGE);

	router.all('/', access.method([HTTPMethod.GET]), ...guard, (req: Request, res: Response) => controller.roles(req, res));

	router.all('/:roleId/permissions',
		access.method([HTTPMethod.GET, HTTPMethod.PUT]), ...guard, access.json([HTTPMethod.PUT]),
		(req: Request, res: Response) => req.method === HTTPMethod.PUT ? controller.replacePermissions(req, res) : controller.rolePermissions(req, res)
	);

	return router;
}

/** All permissions, mounted at /api/v1/admin/permissions. */
export function createAdminPermissionsRoute(controller: AdminRoleController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.permission(ROLES_MANAGE), (req: Request, res: Response) => controller.permissions(req, res));
	return router;
}

/** Read-only audit trail, mounted at /api/v1/admin/audit-logs. No other method is accepted. */
export function createAdminAuditRoute(controller: AdminAuditController, access: AdminAccess): Router {
	const router: Router = Router();
	router.all('/', access.method([HTTPMethod.GET]), ...access.permission(AUDIT_READ), (req: Request, res: Response) => controller.list(req, res));
	return router;
}
