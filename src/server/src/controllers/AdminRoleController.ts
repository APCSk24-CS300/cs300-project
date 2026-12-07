import type { Request, Response } from 'express';
import type { AdminAuditService, AdminRoleService } from '../services/AdminRoleService.ts';
import { fail, ok, paged, withEtag } from '../helper/adminResponses.ts';
import { guarded, readIfMatch } from './AdminUserController.ts';
import { refuse } from '../helper/permissionResponses.ts';

/**
 * HTTP handling for roles, permissions and the audit trail (UC-29, UC-30).
 *
 * - <code>GET /roles</code>, <code>GET /roles/:roleId/permissions</code> (<code>users.manage</code> or <code>roles.manage</code>)
 * - <code>PUT /roles/:roleId/permissions</code>, <code>GET|POST /roles/:roleId/default-application</code>, <code>GET /permissions</code> (<code>roles.manage</code>)
 * - <code>GET /audit-logs</code> (<code>audit.read</code>), read-only
 */
export class AdminRoleController {
	private readonly service: AdminRoleService;

	constructor(service: AdminRoleService) {
		this.service = service;
	}

	roles = (_req: Request, res: Response): Promise<void> => guarded(res, 'role_list', async () => {
		ok(res, await this.service.listRoles());
	});

	permissions = (_req: Request, res: Response): Promise<void> => guarded(res, 'permission_list', async () => {
		ok(res, await this.service.listPermissions());
	});

	rolePermissions = (req: Request, res: Response): Promise<void> => guarded(res, 'role_permissions', async () => {
		const value = await this.service.getRolePermissions(String(req.params.roleId));
		if (!value) return fail(res, 404, 'NOT_FOUND', 'This role does not exist');
		withEtag(res, value.version);
		ok(res, value);
	});

	replacePermissions = (req: Request, res: Response): Promise<void> => guarded(res, 'role_permissions_replace', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		const outcome = await this.service.replaceRolePermissions(String(req.params.roleId), req.body, version, { actorUserId: String((res.locals.user as { sub: string }).sub) });
		switch (outcome.kind) {
			case 'ok':
				withEtag(res, outcome.value.version);
				return ok(res, outcome.value);
			case 'invalid':
				return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', outcome.errors);
			case 'unknown_permission':
				return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'permissionIds', code: 'UNKNOWN_PERMISSION', message: `Unknown permission ids: ${outcome.ids.join(', ')}` }]);
			case 'protected_permission':
				return fail(res, 400, 'ROLE_POLICY_VIOLATION', `The administrator role must keep these permissions: ${outcome.codes.join(', ')}`);
			case 'not_found':
				return fail(res, 404, 'NOT_FOUND', 'This role does not exist');
			case 'precondition_failed':
				withEtag(res, outcome.current.version);
				return void res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: 'The role was changed by someone else, review the latest permissions', current: outcome.current });
			default:
				return refuse(res, outcome);
		}
	});

	previewDefault = (req: Request, res: Response): Promise<void> => guarded(res, 'role_default_preview', async () => {
		const outcome = await this.service.previewDefault(String(req.params.roleId), String((res.locals.user as { sub: string }).sub));
		if (outcome.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This role does not exist');
		if (outcome.kind !== 'ok') return refuse(res, outcome);
		withEtag(res, outcome.value.version);
		ok(res, outcome.value);
	});

	applyDefault = (req: Request, res: Response): Promise<void> => guarded(res, 'role_default_apply', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		const outcome = await this.service.applyDefault(String(req.params.roleId), req.body, version, { actorUserId: String((res.locals.user as { sub: string }).sub) });
		switch (outcome.kind) {
			case 'ok':
				return ok(res, { updated: outcome.updated });
			case 'invalid':
				return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', outcome.errors);
			case 'not_found':
				return fail(res, 404, 'NOT_FOUND', 'This role does not exist');
			case 'precondition_failed':
				withEtag(res, outcome.current.version);
				return void res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: 'The accounts affected have changed, review the new list', current: outcome.current });
			default:
				return refuse(res, outcome);
		}
	});
}

export class AdminAuditController {
	private readonly service: AdminAuditService;

	constructor(service: AdminAuditService) {
		this.service = service;
	}

	list = (req: Request, res: Response): Promise<void> => guarded(res, 'audit_list', async () => {
		const result = await this.service.list(req.query as Record<string, unknown>);
		if (result.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', result.errors);
		ok(res, paged(result.items, result.page, result.limit, result.total));
	});
}
