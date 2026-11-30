import type { Pool, PoolClient } from 'pg';
import type { ChangeContext } from '../types/AdminUser.ts';
import type {
	AdminAuditStore, AdminPermission, AdminRole, AdminRoleStore, AuditEntryView, AuditFilters, RoleChange, RolePermissions
} from '../types/AdminRole.ts';
import { PROTECTED_ADMIN_PERMISSIONS } from '../types/AdminRole.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';

type Queryable = Pick<PoolClient, 'query'>;

interface RoleRow { id: string, code: AdminRole['code'], name: string, description: string | null, version: number }
interface PermissionRow { id: string, code: string, description: string | null }

const WHOLE_NUMBER = /^[0-9]{1,9}$/;

const toRole = (r: RoleRow): AdminRole => ({ id: r.id, code: r.code, name: r.name, ...(r.description ? { description: r.description } : {}) });
const toPermission = (p: PermissionRow): AdminPermission => ({ id: p.id, code: p.code, ...(p.description ? { description: p.description } : {}) });

/**
 * <code>AdminRoleStore</code> over "Role", "Permission" and "RolePermission". Replacing a role's permissions locks the
 * role row, checks its version, applies the change and writes the audit entry in one transaction. The permissions
 * administration needs (<code>PROTECTED_ADMIN_PERMISSIONS</code>) can never be removed from the administrator role.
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
		const permissions = await client.query<PermissionRow>(
			`SELECT p.permission_id::text AS id, p.code, p.description
			 FROM "RolePermission" rp JOIN "Permission" p ON p.permission_id = rp.permission_id
			 WHERE rp.role_id = $1 ORDER BY p.code`, [roleId]);
		return { role: toRole(role.rows[0]), permissions: permissions.rows.map(toPermission), version: role.rows[0].version };
	}

	getRolePermissions(roleId: string): Promise<RolePermissions | null> {
		return this.load(this.pool, roleId);
	}

	async replaceRolePermissions(roleId: string, permissionIds: string[], version: number | null, ctx: ChangeContext): Promise<RoleChange> {
		return withTransaction(this.pool, async (client): Promise<RoleChange> => {
			const current = await this.load(client, roleId, true);
			if (!current) return { kind: 'not_found' };
			if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };

			const wanted = permissionIds.filter(id => WHOLE_NUMBER.test(id));
			const known = await client.query<PermissionRow>(
				`SELECT permission_id::text AS id, code, description FROM "Permission" WHERE permission_id = ANY($1::int[])`, [wanted]);
			const knownIds = new Set(known.rows.map(r => r.id));
			const unknown = permissionIds.filter(id => !knownIds.has(id));
			if (unknown.length > 0) return { kind: 'unknown_permission', ids: unknown };
			if (current.role.code === 'administrator') {
				const codes = new Set(known.rows.map(r => r.code));
				const missing = PROTECTED_ADMIN_PERMISSIONS.filter(c => !codes.has(c));
				if (missing.length > 0) return { kind: 'protected_permission', codes: missing };
			}

			await client.query(`DELETE FROM "RolePermission" WHERE role_id = $1`, [roleId]);
			if (wanted.length > 0) {
				await client.query(
					`INSERT INTO "RolePermission" (role_id, permission_id) SELECT $1, permission_id FROM "Permission" WHERE permission_id = ANY($2::int[])`,
					[roleId, wanted]);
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
