import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminOrganizationMemberController } from '../controllers/AdminOrganizationMemberController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import { USERS_MANAGE } from './AdminUsersRoute.ts';

/**
 * Organization memberships, mounted at /api/v1/admin/organizations next to the read-only organization list (UC-29, spec 007).
 * Check order: method, token, account, permission `users.manage`, content type, controller (which validates, then reads or writes).
 */
export function createAdminOrganizationMembersRoute(controller: AdminOrganizationMemberController, access: AdminAccess): Router {
	const router: Router = Router();
	const guard = access.permission(USERS_MANAGE);

	router.all('/:organizationId/members',
		access.method([HTTPMethod.GET, HTTPMethod.POST]), ...guard, access.json([HTTPMethod.POST]),
		(req: Request, res: Response) => req.method === HTTPMethod.POST ? controller.assign(req, res) : controller.list(req, res));

	router.all('/:organizationId/members/:membershipId',
		access.method([HTTPMethod.PATCH]), ...guard, access.json([HTTPMethod.PATCH]),
		(req: Request, res: Response) => controller.end(req, res));

	return router;
}
