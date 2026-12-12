import type { Pool, PoolClient } from 'pg';
import type { ChangeContext } from '../types/AdminUser.ts';
import type {
	AdminAuditStore, AdminPermission, AdminRole, AdminRoleStore, AuditEntryView, AuditFilters, DefaultApplication, DefaultApply, DefaultPreview,
	RoleChange, RolePermissions
} from '../types/AdminRole.ts';
import { PROTECTED_ADMIN_PERMISSIONS } from '../types/AdminRole.ts';
import { ADMINISTRATORS_MANAGE } from '../types/PermissionModel.ts';
import { appliedDefault, difference, holds, outsideCeiling, sameSet } from '../helper/permissionRules.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import { assertNothingLost, lockAdministrators, permissionsById, PermissionRefused, readAdministrators, roleSets, writeAccountSet } from './AccountPermissionRepository.ts';

type Queryable = Pick<PoolClient, 'query'>;

interface RoleRow { id: string, code: AdminRole['code'], name: string, description: string | null, version: number }
interface PermissionRow { id: string, code: string, description: string | null }

const WHOLE_NUMBER = /^[0-9]{1,9}$/;

const toRole = (r: RoleRow): AdminRole => ({ id: r.id, code: r.code, name: r.name, ...(r.description ? { description: r.description } : {}) });
const toPermission = (p: PermissionRow): AdminPermission => ({ id: p.id, code: p.code, ...(p.description ? { description: p.description } : {}) });

/**
 * <code>AdminRoleStore</code> over "Role", "Permission", "RolePermission" (the role default) and "RoleAllowedPermission"
 * (the allowed set, read only). Replacing a default locks the role row, checks its version, applies the change and writes
 * the audit entry in one transaction; it changes no account. The permissions administration needs
 * (<code>PROTECTED_ADMIN_PERMISSIONS</code>) can never be removed from the administrator default. Applying a default to
 * existing accounts is a separate operation.
 *
 * @example <caption>Usage</caption>
 * const store = new AdminRoleRepository(DbConnection.pool);
 * await store.replaceRolePermissions('2', ['900', '10'], 1, { actorUserId: 'SEED-ADMIN', reason: 'Managers may view reports' });
 */
export class AdminRoleRepository implements AdminRoleStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async listRoles(): Promise<AdminRole[]> {
		const { rows } = await this.pool.query<RoleRow>(`SELECT role_id::text AS id, code, name, description, version FROM "Role" ORDER BY role_id`);
		return rows.map(toRole);
	}

	async listPermissions(): Promise<AdminPermission[]> {
		const { rows } = await this.pool.query<PermissionRow>(`SELECT permission_id::text AS id, code, description FROM "Permission" ORDER BY code`);
		return rows.map(toPermission);
	}

	private async load(client: Queryable, roleId: string, lock = false): Promise<RolePermissions | null> {
		if (!WHOLE_NUMBER.test(roleId)) return null;
		const role = await client.query<RoleRow>(
			`SELECT role_id::text AS id, code, name, description, version FROM "Role" WHERE role_id = $1${lock ? ' FOR UPDATE' : ''}`, [roleId]);
		if (!role.rows[0]) return null;
		const sets = await roleSets(client, role.rows[0].code);
		return { role: toRole(role.rows[0]), permissions: sets.defaults, allowed: sets.allowed, version: role.rows[0].version };
	}

	getRolePermissions(roleId: string): Promise<RolePermissions | null> {
		return this.load(this.pool, roleId);
	}

	async replaceRolePermissions(roleId: string, permissionIds: string[], version: number | null, ctx: ChangeContext): Promise<RoleChange> {
		return withTransaction(this.pool, async (client): Promise<RoleChange> => {
			const admins = await lockAdministrators(client);
			const current = await this.load(client, roleId, true);
			if (!current) return { kind: 'not_found' };
			if (current.role.code === 'administrator' && !holds(admins, ctx.actorUserId, ADMINISTRATORS_MANAGE)) return { kind: 'administrators_manage_required' };
			if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };

			const { known, unknown } = await permissionsById(client, permissionIds);
			if (unknown.length > 0) return { kind: 'unknown_permission', ids: unknown };
			const allowed = current.allowed.map(p => p.code).filter(c => c !== ADMINISTRATORS_MANAGE);
			const outside = outsideCeiling(known.map(p => p.code), allowed);
			if (outside.length > 0) return { kind: 'not_allowed_for_role', codes: outside };
			if (current.role.code === 'administrator') {
				const codes = new Set(known.map(p => p.code));
				const missing = PROTECTED_ADMIN_PERMISSIONS.filter(c => !codes.has(c));
				if (missing.length > 0) return { kind: 'protected_permission', codes: missing };
			}

			await client.query(`DELETE FROM "RolePermission" WHERE role_id = $1`, [roleId]);
			if (permissionIds.length > 0) {
				await client.query(
					`INSERT INTO "RolePermission" (role_id, permission_id) SELECT $1, permission_id FROM "Permission" WHERE permission_id = ANY($2::int[])`,
					[roleId, permissionIds]);
			}
			await client.query(`UPDATE "Role" SET version = version + 1 WHERE role_id = $1`, [roleId]);
			const next = (await this.load(client, roleId))!;
			await writeAudit(client, {
				actorUserId: ctx.actorUserId, entityType: 'Role', entityId: roleId, action: 'role.permissions.replace', reason: ctx.reason,
				before: { permissions: current.permissions.map(p => p.code) }, after: { permissions: next.permissions.map(p => p.code) }
			});
			return { kind: 'ok', value: next };
		});
	}

	/** The accounts of the role, except the caller, whose own set differs from what the default would give them. */
	private async application(client: Queryable, current: RolePermissions, actorUserId: string): Promise<DefaultApplication> {
		const { rows } = await client.query<{ user_id: string, full_name: string, email: string, is_active: boolean | null, codes: string[] | null }>(
			`SELECT u.user_id, u.full_name, u.email, u.is_active,
			        ARRAY(SELECT p.code FROM "UserPermission" up JOIN "Permission" p ON p.permission_id = up.permission_id WHERE up.user_id = u.user_id ORDER BY p.code) AS codes
			 FROM "User" u JOIN "UserRole" ur ON ur.user_id = u.user_id
			 WHERE ur.role_id = $1 AND u.user_id <> $2 ORDER BY lower(u.full_name), u.user_id`, [current.role.id, actorUserId]);
		const defaults = current.permissions.map(p => p.code);
		const accounts = rows
			.map(r => ({ row: r, codes: r.codes ?? [] }))
			.filter(({ codes }) => !sameSet(codes, appliedDefault(codes, defaults)))
			.map(({ row, codes }) => ({
				userId: row.user_id, fullName: row.full_name, email: row.email,
				status: row.is_active === false ? 'inactive' as const : 'active' as const,
				...difference(codes, appliedDefault(codes, defaults))
			}));
		return { role: current.role, version: current.version, accounts };
	}

	async previewDefault(roleId: string, actorUserId: string): Promise<DefaultPreview> {
		const current = await this.load(this.pool, roleId);
		if (!current) return { kind: 'not_found' };
		if (current.role.code === 'administrator' && !holds(await readAdministrators(this.pool), actorUserId, ADMINISTRATORS_MANAGE)) {
			return { kind: 'administrators_manage_required' };
		}
		return { kind: 'ok', value: await this.application(this.pool, current, actorUserId) };
	}

	async applyDefault(roleId: string, userIds: string[], version: number | null, ctx: ChangeContext): Promise<DefaultApply> {
		try {
			return await withTransaction(this.pool, async (client): Promise<DefaultApply> => {
				const admins = await lockAdministrators(client);
				const current = await this.load(client, roleId, true);
				if (!current) return { kind: 'not_found' };
				if (current.role.code === 'administrator' && !holds(admins, ctx.actorUserId, ADMINISTRATORS_MANAGE)) return { kind: 'administrators_manage_required' };
				const preview = await this.application(client, current, ctx.actorUserId);
				// The caller confirmed a list: apply to exactly that list, or show the new one.
				if ((version !== null && version !== current.version) || !sameSet(userIds, preview.accounts.map(a => a.userId))) {
					return { kind: 'precondition_failed', current: preview };
				}
				const ids = new Map(current.allowed.map(p => [p.code, p.id]));
				const defaults = current.permissions.map(p => p.code);
				for (const account of preview.accounts) {
					const own = await client.query<{ code: string }>(
						`SELECT p.code FROM "UserPermission" up JOIN "Permission" p ON p.permission_id = up.permission_id WHERE up.user_id = $1 ORDER BY p.code`, [account.userId]);
					const before = own.rows.map(r => r.code);
					const after = appliedDefault(before, defaults).filter(c => ids.has(c));
					await writeAccountSet(client, account.userId, after.map(c => ids.get(c)!), ctx.actorUserId);
					await client.query(`UPDATE "User" SET version = version + 1 WHERE user_id = $1`, [account.userId]);
					await writeAudit(client, {
						actorUserId: ctx.actorUserId, entityType: 'User', entityId: account.userId, action: 'role.default.apply', reason: ctx.reason,
						before: { permissions: before }, after: { permissions: after }
					});
				}
				await assertNothingLost(client, admins);
				return { kind: 'ok', updated: preview.accounts.length };
			});
		} catch (err) {
			if (err instanceof PermissionRefused) return err.refusal;
			throw err;
		}
	}
}

interface AuditRow {
	audit_id: string,
	occurred_at: Date,
	actor_user_id: string,
	actor_name: string | null,
	action: string,
	entity_type: string,
	entity_id: string,
	reason: string | null,
	before_values: Record<string, unknown> | null,
	after_values: Record<string, unknown> | null,
	total: string
}

/**
 * Read-only <code>AdminAuditStore</code> over "AuditLog" (newest first). It has no write method, and the database
 * rejects UPDATE and DELETE on the table (src/db/admin_schema.sql).
 */
export class AdminAuditRepository implements AdminAuditStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async list(filters: AuditFilters, page: number, limit: number): Promise<{ items: AuditEntryView[], total: number }> {
		const where: string[] = [];
		const params: unknown[] = [];
		const bind = (value: unknown): string => { params.push(value); return `$${params.length}`; };
		if (filters.actorId) where.push(`a.actor_user_id = ${bind(filters.actorId)}`);
		if (filters.action) where.push(`a.action = ${bind(filters.action)}`);
		if (filters.entityType) where.push(`a.entity_type = ${bind(filters.entityType)}`);
		if (filters.entityId) where.push(`a.entity_id = ${bind(filters.entityId)}`);
		if (filters.from) where.push(`a.occurred_at >= ${bind(filters.from)}::date`);
		if (filters.to) where.push(`a.occurred_at < (${bind(filters.to)}::date + 1)`);
		const limitP = bind(limit);
		const offsetP = bind((page - 1) * limit);
		const { rows } = await this.pool.query<AuditRow>(
			`SELECT a.audit_id::text AS audit_id, a.occurred_at, a.actor_user_id, u.full_name AS actor_name, a.action, a.entity_type,
			        a.entity_id, a.reason, a.before_values, a.after_values, COUNT(*) OVER() AS total
			 FROM "AuditLog" a LEFT JOIN "User" u ON u.user_id = a.actor_user_id
			 ${where.length > 0 ? 'WHERE ' + where.join(' AND ') : ''}
			 ORDER BY a.occurred_at DESC, a.audit_id DESC LIMIT ${limitP} OFFSET ${offsetP}`, params);
		let total = rows.length > 0 ? Number(rows[0].total) : 0;
		if (rows.length === 0 && page > 1) {
			const count = await this.pool.query<{ n: string }>(
				`SELECT COUNT(*) AS n FROM "AuditLog" a ${where.length > 0 ? 'WHERE ' + where.join(' AND ') : ''}`, params.slice(0, params.length - 2));
			total = Number(count.rows[0].n);
		}
		return {
			items: rows.map(r => ({
				id: r.audit_id, occurredAt: r.occurred_at.toISOString(), actor: { id: r.actor_user_id, fullName: r.actor_name ?? r.actor_user_id },
				action: r.action, entityType: r.entity_type, entityId: r.entity_id, reason: r.reason, beforeValues: r.before_values, afterValues: r.after_values
			})),
			total
		};
	}
}
