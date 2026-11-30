// Roles, permissions and the audit trail for the administrator area (UC-29), shaped like openapi.yaml.
import type { ChangeContext, RoleCode } from './AdminUser.ts';

export interface AdminRole {
	id: string,
	code: RoleCode,
	name: string,
	description?: string
}

export interface AdminPermission {
	id: string,
	code: string,
	description?: string
}

export interface RolePermissions {
	role: AdminRole,
	permissions: AdminPermission[],
	version: number
}

/** Permissions the administrator role must always keep (spec FR-005, clarification Q1). */
export const PROTECTED_ADMIN_PERMISSIONS: readonly string[] = [
	'users.manage', 'roles.manage', 'criteria.manage', 'reports.view', 'audit.read'
];

export type RoleChange =
	| { kind: 'ok', value: RolePermissions }
	| { kind: 'not_found' }
	| { kind: 'precondition_failed', current: RolePermissions }
	| { kind: 'unknown_permission', ids: string[] }
	| { kind: 'protected_permission', codes: string[] };

export interface AdminRoleStore {
	listRoles(): Promise<AdminRole[]>,
	listPermissions(): Promise<AdminPermission[]>,
	getRolePermissions(roleId: string): Promise<RolePermissions | null>,
	/** Replaces the role's permission set. Audit action <code>role.permissions.replace</code> with before and after code lists. */
	replaceRolePermissions(roleId: string, permissionIds: string[], version: number | null, ctx: ChangeContext): Promise<RoleChange>
}

export interface AuditEntryView {
	id: string,
	occurredAt: string,
	actor: { id: string, fullName: string },
	action: string,
	entityType: string,
	entityId: string,
	reason: string | null,
	beforeValues: Record<string, unknown> | null,
	afterValues: Record<string, unknown> | null
}

export interface AuditFilters {
	from?: string,
	to?: string,
	actorId?: string,
	action?: string,
	entityType?: string,
	entityId?: string
}

/** Read-only: there is deliberately no method that changes or deletes an entry. */
export interface AdminAuditStore {
	list(filters: AuditFilters, page: number, limit: number): Promise<{ items: AuditEntryView[], total: number }>
}
