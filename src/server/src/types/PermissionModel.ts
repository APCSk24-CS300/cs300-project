// Account permission model (specs/008-permission-model, UC-29): the role ceiling, the role default, the account set and
// the rules that govern administrators.
import type { ChangeContext, RoleCode } from './AdminUser.ts';
import type { AdminPermission } from './AdminRole.ts';

/** The right to create administrators and to change what administrators may do (FR-011, FR-012). */
export const ADMINISTRATORS_MANAGE = 'administrators.manage';

/** Codes that at least one active administrator must always hold (FR-014). */
export const GUARDED_PERMISSIONS: readonly string[] = [
	ADMINISTRATORS_MANAGE, 'users.manage', 'roles.manage', 'criteria.manage', 'reports.view', 'audit.read'
];

export type ReadOnlyReason = 'self' | 'administrators_manage_required' | 'roles_manage_required';

/** openapi.yaml `AccountPermissionsResponse.data`. */
export interface AccountPermissions {
	userId: string,
	role: RoleCode,
	permissions: AdminPermission[],
	allowed: AdminPermission[],
	roleDefault: AdminPermission[],
	version: number,
	readOnlyReason: ReadOnlyReason | null
}

/** One account the "apply default" action would change. */
export interface DefaultApplicationAccount {
	userId: string,
	fullName: string,
	email: string,
	status: 'active' | 'inactive',
	added: string[],
	removed: string[]
}

/** Why a change was refused by a permission rule. */
export type PermissionRefusal =
	| { kind: 'administrators_manage_required' }
	| { kind: 'roles_manage_required' }
	| { kind: 'not_allowed_for_role', codes: string[] }
	| { kind: 'last_permission_holder', codes: string[] };

export type AccountPermissionChange =
	| { kind: 'ok', value: AccountPermissions }
	| { kind: 'not_found' }
	| { kind: 'precondition_failed', current: AccountPermissions }
	| { kind: 'self_protection' }
	| { kind: 'unknown_permission', ids: string[] }
	| PermissionRefusal;

/** The permission set of one account (UC-29). */
export interface AccountPermissionStore {
	/** Null when the account does not exist or has no role. */
	get(userId: string, actorUserId: string): Promise<AccountPermissions | null>,
	/** Replaces the account set in one transaction with its audit entry. */
	replace(userId: string, permissionIds: string[], version: number | null, ctx: ChangeContext): Promise<AccountPermissionChange>
}
