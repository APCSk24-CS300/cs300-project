import type { Pool, PoolClient } from 'pg';

type Queryable = Pick<PoolClient, 'query'>;

/** One audit entry (BR-ADM-03, BR-ADM-09): who changed what, why, and the values before and after. */
export interface AuditEntry {
	actorUserId: string | null,
	/** Table-like name, for example <code>User</code> or <code>Role</code>. */
	entityType: string,
	entityId: string,
	/** Dotted action name, for example <code>user.role.update</code>. */
	action: string,
	/** The administrator's reason. <code>AuditLog.reason</code> is NOT NULL, so the action name is used when absent. */
	reason?: string,
	before?: unknown,
	after?: unknown
}

/**
 * Inserts one row into <code>"AuditLog"</code> with the caller's client, so it commits or rolls back together with the change it records.
 * Never put passwords or password hashes in <code>before</code> or <code>after</code>.
 * @param {Queryable} client - The transaction's client, from <code>withTransaction</code>.
 * @param {AuditEntry} entry
 * @returns The audit row identifier when requested.
 *
 * @example <caption>Usage</caption>
 * await withTransaction(pool, async (client) => {
 *   await client.query('UPDATE "Role" SET version = version + 1 WHERE role_id = $1', [2]);
 *   await writeAudit(client, { actorUserId: 'SEED-ADMIN', entityType: 'Role', entityId: '2', action: 'role.permissions.replace', reason: 'Grant reports', before: { codes: [] }, after: { codes: ['reports.view'] } });
 * });
 */
export function writeAudit(client: Queryable, entry: AuditEntry): Promise<void>;
export function writeAudit(client: Queryable, entry: AuditEntry, returnId: true): Promise<string>;
export async function writeAudit(client: Queryable, entry: AuditEntry, returnId = false): Promise<void | string> {
	const reason = entry.reason && entry.reason.trim() ? entry.reason.trim() : entry.action;
	const result = await client.query<{ id: string }>(
		`INSERT INTO "AuditLog" (actor_user_id, entity_type, entity_id, action, reason, before_values, after_values)
		 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb) ${returnId ? 'RETURNING audit_id::text AS id' : ''}`,
		[
			entry.actorUserId, entry.entityType, entry.entityId, entry.action, reason,
			entry.before === undefined || entry.before === null ? null : JSON.stringify(entry.before),
			entry.after === undefined || entry.after === null ? null : JSON.stringify(entry.after)
		]);
	if (returnId) return result.rows[0].id;
}

/**
 * Runs <code>fn</code> in one transaction: <code>BEGIN</code>, then <code>COMMIT</code> when it returns, or <code>ROLLBACK</code> and rethrow when it throws. The client is always released.
 * @param {Pick<Pool, 'connect'>} pool - The main database pool.
 * @param {(client: PoolClient) => Promise<T>} fn - The work, using only the given client.
 * @returns {Promise<T>} What <code>fn</code> returned.
 *
 * @example <caption>Usage</caption>
 * const created = await withTransaction(DbConnection.pool, async (client) => { ... });
 */
export async function withTransaction<T>(pool: Pick<Pool, 'connect'>, fn: (client: PoolClient) => Promise<T>): Promise<T> {
	const client = await pool.connect();
	let discard = false;
	try {
		await client.query('BEGIN');
		const result = await fn(client);
		await client.query('COMMIT');
		return result;
	} catch (err) {
		try { await client.query('ROLLBACK'); } catch { discard = true; }
		throw err;
	} finally {
		if (discard) client.release(true);
		else client.release();
	}
}
