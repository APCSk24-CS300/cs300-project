// User accounts for the administrator area (UC-29), shaped like openapi.yaml AdminUser.
import type { PermissionRefusal } from './PermissionModel.ts';

export type RoleCode = 'student' | 'manager' | 'administrator';
export const ROLE_CODES: readonly RoleCode[] = ['student', 'manager', 'administrator'];

export interface FacultySummary {
	id: string,
	code: string,
	name: string
}

/** openapi.yaml `AdminUser`. <code>id</code> is <code>User.user_id</code>, which is the student number for students. */
export interface AdminUser {
	id: string,
	email: string,
	fullName: string,
	phoneNumber: string | null,
	status: 'active' | 'inactive',
	studentNumber: string | null,
	faculty: FacultySummary | null,
	role: RoleCode | null,
	permissions?: string[],
	createdAt: string,
	version: number
}

export interface UserFilters {
	search?: string,
	role?: RoleCode,
	status?: 'active' | 'inactive',
	facultyId?: string,
	sortBy: 'createdAt' | 'fullName' | 'email',
	sortOrder: 'asc' | 'desc'
}

/** Who makes a change and why; written to AuditLog with it. */
export interface ChangeContext {
	actorUserId: string,
	reason?: string
}

export interface CreateUserInput {
	id: string,
	email: string,
	fullName: string,
	role: RoleCode,
	studentNumber: string | null,
	facultyId: string | null,
	phoneNumber: string | null,
	passwordHash: string,
	/** The reviewed permission set; absent means the role default. */
	permissionIds?: string[]
}

export interface UpdateUserPatch {
	fullName?: string,
	phoneNumber?: string | null
}

/** Result of a user write. The store applies the change and its audit entry in one transaction. */
export type UserChange =
	| { kind: 'ok', user: AdminUser }
	| { kind: 'not_found' }
	| { kind: 'precondition_failed', current: AdminUser }
	| { kind: 'self_protection' }
	| { kind: 'last_administrator' }
	| { kind: 'duplicate', field: 'email' | 'studentNumber' }
	| { kind: 'unknown_faculty' }
	| { kind: 'unknown_permission', ids: string[] }
	| { kind: 'role_unchanged_permissions' }
	| PermissionRefusal;

/** An existing account matched by a bulk import (UC-29 step 5). */
export interface ImportUserInfo {
	id: string,
	email: string,
	role: RoleCode | null,
	active: boolean,
	facultyId: string | null
}

/**
 * Account persistence. <code>UserRepository</code>-style implementation over PostgreSQL in production
 * (<code>AdminUserRepository</code>), in-memory fake in tests (tests/helpers/adminFakes.ts). Both apply the same rules.
 */
export interface AdminUserStore {
	list(filters: UserFilters, page: number, limit: number): Promise<{ items: AdminUser[], total: number }>,
	get(id: string): Promise<AdminUser | null>,
	listFaculties(): Promise<FacultySummary[]>,
	/** Creates the account, its single role and its student, manager or administrator row; audit action <code>user.create</code>. */
	create(input: CreateUserInput, ctx: ChangeContext): Promise<UserChange>,
	/** Audit action <code>user.update</code>. <code>version</code> null skips the precondition. */
	update(id: string, patch: UpdateUserPatch, version: number | null, ctx: ChangeContext): Promise<UserChange>,
	/**
	 * Replaces the single role and the account's permissions with the reviewed set of the new role (its default when absent).
	 * Refuses the acting administrator, the last active administrator and the permission rules of spec 008. Audit action <code>user.role.update</code>.
	 */
	changeRole(id: string, role: RoleCode, version: number | null, ctx: ChangeContext, permissionIds?: string[]): Promise<UserChange>,
	/** Enables or disables the account. Same safeguards as <code>changeRole</code>. Audit action <code>user.status.update</code>. */
	changeStatus(id: string, active: boolean, version: number | null, ctx: ChangeContext): Promise<UserChange>,
	/** Accounts matching any of these emails or ids, how many administrators are active and whether the caller may govern them. */
	findForImport(emails: string[], ids: string[], actorUserId: string): Promise<{ users: ImportUserInfo[], activeAdministrators: number, administratorsManage: boolean }>,
	/** Stores a new temporary-password hash, marks the account as requiring a password change, bumps the version. Audit action <code>user.password.reissue</code> (no password in it). */
	setTemporaryPassword(id: string, passwordHash: string, ctx: ChangeContext): Promise<UserChange>
}
