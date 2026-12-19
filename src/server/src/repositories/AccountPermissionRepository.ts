import type { Pool, PoolClient } from 'pg';
import type { AdminPermission } from '../types/AdminRole.ts';
import type { ChangeContext, RoleCode } from '../types/AdminUser.ts';
import type { AccountPermissionChange, AccountPermissions, AccountPermissionStore, PermissionRefusal } from '../types/PermissionModel.ts';
import { ADMINISTRATORS_MANAGE } from '../types/PermissionModel.ts';
import { holds, lostPermissions, outsideCeiling, readOnlyReason, sameSet, type AdministratorState } from '../helper/permissionRules.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import { EFFECTIVE_CODES } from './effectivePermissions.ts';

type Queryable = Pick<PoolClient, 'query'>;

interface PermissionRow { id: string, code: string, description: string | null }

const WHOLE_NUMBER = /^[0-9]{1,9}$/;
const toPermission = (p: PermissionRow): AdminPermission => ({ id: p.id, code: p.code, ...(p.description ? { description: p.description } : {}) });

/** Thrown inside a transaction when a rule is only known to be broken after writing, so that everything rolls back. */
export class PermissionRefused extends Error {
	readonly refusal: PermissionRefusal;
	constructor(refusal: PermissionRefusal) {
		super(refusal.kind);
		this.refusal = refusal;
	}
}

/** Every administrator with its own set. */
export async function readAdministrators(client: Queryable, lock = false): Promise<AdministratorState[]> {
	const { rows } = await client.query<{ id: string, active: boolean | null, codes: string[] | null }>(
		`SELECT u.user_id AS id, u.is_active AS active,
		        ARRAY(SELECT p.code FROM "UserPermission" up JOIN "Permission" p ON p.permission_id = up.permission_id WHERE up.user_id = u.user_id) AS codes
		 FROM "User" u JOIN "UserRole" ur ON ur.user_id = u.user_id JOIN "Role" r ON r.role_id = ur.role_id
		 WHERE r.code = 'administrator' ORDER BY u.user_id${lock ? ' FOR UPDATE OF u' : ''}`);
	return rows.map(r => ({ id: r.id, active: r.active !== false, codes: r.codes ?? [] }));
}

/**
 * Serializes every change that can touch the administrators (FR-015): a transaction-wide advisory lock first, so that the
 * rows read afterwards include what the previous holder of the lock committed, then the administrator rows in id order.
 */
export async function lockAdministrators(client: Queryable): Promise<AdministratorState[]> {
	await client.query(`SELECT pg_advisory_xact_lock(hashtext('myhcmus.administrators'))`);
	return readAdministrators(client, true);
}

/** Re-reads the administrators after a write and rolls the transaction back when a guarded code lost its last holder. */
export async function assertNothingLost(client: Queryable, before: AdministratorState[]): Promise<void> {
	const lost = lostPermissions(before, await readAdministrators(client));
	if (lost.length > 0) throw new PermissionRefused({ kind: 'last_permission_holder', codes: lost });
}

/** The default and the allowed set of a role. */
export async function roleSets(client: Queryable, role: RoleCode): Promise<{ defaults: AdminPermission[], allowed: AdminPermission[] }> {
	const defaults = await client.query<PermissionRow>(
		`SELECT p.permission_id::text AS id, p.code, p.description FROM "Role" r
		 JOIN "RolePermission" rp ON rp.role_id = r.role_id JOIN "Permission" p ON p.permission_id = rp.permission_id
		 WHERE r.code = $1 ORDER BY p.code`, [role]);
	const allowed = await client.query<PermissionRow>(
		`SELECT p.permission_id::text AS id, p.code, p.description FROM "Role" r
		 JOIN "RoleAllowedPermission" a ON a.role_id = r.role_id JOIN "Permission" p ON p.code = a.permission_code
		 WHERE r.code = $1 ORDER BY p.code`, [role]);
	return { defaults: defaults.rows.map(toPermission), allowed: allowed.rows.map(toPermission) };
}

/** The permissions with these ids, and the ids that name nothing. */
export async function permissionsById(client: Queryable, ids: string[]): Promise<{ known: AdminPermission[], unknown: string[] }> {
	const { rows } = await client.query<PermissionRow>(
		`SELECT permission_id::text AS id, code, description FROM "Permission" WHERE permission_id = ANY($1::int[])`,
		[ids.filter(id => WHOLE_NUMBER.test(id))]);
	const found = new Set(rows.map(r => r.id));
	return { known: rows.map(toPermission), unknown: ids.filter(id => !found.has(id)) };
}

/** The account's own set. */
export async function accountSet(client: Queryable, userId: string): Promise<AdminPermission[]> {
	const { rows } = await client.query<PermissionRow>(
		`SELECT p.permission_id::text AS id, p.code, p.description FROM "UserPermission" up
		 JOIN "Permission" p ON p.permission_id = up.permission_id WHERE up.user_id = $1 ORDER BY p.code`, [userId]);
	return rows.map(toPermission);
}

/** Replaces the account's own set. */
export async function writeAccountSet(client: Queryable, userId: string, permissionIds: string[], actorUserId: string): Promise<void> {
	await client.query(`DELETE FROM "UserPermission" WHERE user_id = $1`, [userId]);
	if (permissionIds.length > 0) {
		await client.query(
			`INSERT INTO "UserPermission" (user_id, permission_id, granted_by_user_id)
			 SELECT $1, permission_id, $3 FROM "Permission" WHERE permission_id = ANY($2::int[])`, [userId, permissionIds, actorUserId]);
	}
	await client.query(`UPDATE "User" SET permissions_initialized = TRUE WHERE user_id = $1`, [userId]);
}

export type ChosenSet =
	| { kind: 'ok', permissions: AdminPermission[] }
	| { kind: 'unknown_permission', ids: string[] }
	| PermissionRefusal;

/**
 * The set an account receives with a role: the requested one, or the role default. Departing from the default needs
 * <code>roles.manage</code> (D-011); a code outside the allowed set is refused (FR-007).
 */
export async function chooseSet(client: Queryable, role: RoleCode, requested: string[] | undefined, mayEditPermissions: boolean): Promise<ChosenSet> {
	const sets = await roleSets(client, role);
	if (requested === undefined) return { kind: 'ok', permissions: sets.defaults };
	const { known, unknown } = await permissionsById(client, requested);
	if (unknown.length > 0) return { kind: 'unknown_permission', ids: unknown };
	const codes = known.map(p => p.code);
	if (!mayEditPermissions && !sameSet(codes, sets.defaults.map(p => p.code))) return { kind: 'roles_manage_required' };
	const outside = outsideCeiling(codes, sets.allowed.map(p => p.code));
	if (outside.length > 0) return { kind: 'not_allowed_for_role', codes: outside };
	return { kind: 'ok', permissions: known };
}

interface TargetRow { role: RoleCode | null, version: number }

/**
 * <code>AccountPermissionStore</code> over "UserPermission". A change locks the administrators, applies the self,
 * governance, version and ceiling rules, writes the set and its audit entry, and rolls back when a guarded permission
 * would lose its last holder.
 *
 * @example <caption>Usage</caption>
 * const store = new AccountPermissionRepository(DbConnection.pool);
 * await store.replace('STF-1', ['2'], 3, { actorUserId: 'SEED-ADMIN', reason: 'No longer manages activities' });
 */
export class AccountPermissionRepository implements AccountPermissionStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	private async target(client: Queryable, userId: string, lock = false): Promise<{ role: RoleCode, version: number } | null> {
		const { rows } = await client.query<TargetRow>(
			`SELECT r.code AS role, u.version FROM "User" u
			 LEFT JOIN "UserRole" ur ON ur.user_id = u.user_id LEFT JOIN "Role" r ON r.role_id = ur.role_id
			 WHERE u.user_id = $1${lock ? ' FOR UPDATE OF u' : ''}`, [userId]);
		const row = rows[0];
		return row?.role ? { role: row.role, version: row.version } : null;
	}

	private async view(client: Queryable, userId: string, actorUserId: string): Promise<AccountPermissions | null> {
		const target = await this.target(client, userId);
		if (!target) return null;
		const permissions = await accountSet(client, userId);
		const sets = await roleSets(client, target.role);
		const actor = await client.query<{ codes: string[] | null }>(`SELECT ARRAY(${EFFECTIVE_CODES}) AS codes FROM "User" u WHERE u.user_id = $1`, [actorUserId]);
		return {
			userId, role: target.role, permissions, allowed: sets.allowed, roleDefault: sets.defaults, version: target.version,
			readOnlyReason: readOnlyReason(actorUserId, actor.rows[0]?.codes ?? [], userId, target.role)
		};
	}

	get(userId: string, actorUserId: string): Promise<AccountPermissions | null> {
		return this.view(this.pool, userId, actorUserId);
	}

	async replace(userId: string, permissionIds: string[], version: number | null, ctx: ChangeContext): Promise<AccountPermissionChange> {
		try {
			return await withTransaction(this.pool, async (client): Promise<AccountPermissionChange> => {
				const admins = await lockAdministrators(client);
				const target = await this.target(client, userId, true);
				if (!target) return { kind: 'not_found' };
				if (userId === ctx.actorUserId) return { kind: 'self_protection' };
				if (target.role === 'administrator' && !holds(admins, ctx.actorUserId, ADMINISTRATORS_MANAGE)) return { kind: 'administrators_manage_required' };
				if (version !== null && version !== target.version) return { kind: 'precondition_failed', current: (await this.view(client, userId, ctx.actorUserId))! };
				const chosen = await chooseSet(client, target.role, permissionIds, true);
				if (chosen.kind !== 'ok') return chosen;

				if (target.role === 'manager' && (await client.query<{ restricted: boolean }>(
					"SELECT current_user = 'app_runtime' AS restricted"
				)).rows[0].restricted) {
					await client.query('SELECT public.phase_c_replace_manager_permissions($1,$2,$3,$4,$5)',
						[ctx.actorUserId, userId, permissionIds, target.version, ctx.reason]);
					return { kind: 'ok', value: (await this.view(client, userId, ctx.actorUserId))! };
				}

				if (target.role === 'manager' && (await client.query<{ restricted: boolean }>(
					"SELECT current_user = 'app_runtime' AS restricted"
				)).rows[0].restricted) {
					await client.query('SELECT public.phase_c_replace_manager_permissions($1,$2,$3,$4,$5)',
						[ctx.actorUserId, userId, permissionIds, target.version, ctx.reason]);
					return { kind: 'ok', value: (await this.view(client, userId, ctx.actorUserId))! };
				}

				const before = (await accountSet(client, userId)).map(p => p.code);
				await writeAccountSet(client, userId, permissionIds, ctx.actorUserId);
				await client.query(`UPDATE "User" SET version = version + 1 WHERE user_id = $1`, [userId]);
				await assertNothingLost(client, admins);
				const next = (await this.view(client, userId, ctx.actorUserId))!;
				const after = next.permissions.map(p => p.code);
				const governance = before.includes(ADMINISTRATORS_MANAGE) !== after.includes(ADMINISTRATORS_MANAGE);
				await writeAudit(client, {
					actorUserId: ctx.actorUserId, entityType: 'User', entityId: userId,
					action: governance ? 'administrator.governance.update' : 'user.permissions.replace', reason: ctx.reason,
					before: { permissions: before }, after: { permissions: after }
				});
				return { kind: 'ok', value: next };
			});
		} catch (err) {
			if (err instanceof PermissionRefused) return err.refusal;
			throw err;
		}
	}
}
