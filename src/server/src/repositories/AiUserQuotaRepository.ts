import type { Pool } from 'pg';

/** One AiUserQuota row: an administrator's per-user overrides and pause. NULL limits mean the role default. */
export interface UserQuotaRow {
	limit5h: number | null,
	limitWeek: number | null,
	aiDisabled: boolean,
	cooldownUntil: Date | null,
	/** When an administrator last lifted the pause; flags before it no longer count (migration 053). */
	pauseClearedAt?: Date | null
}

export interface UserQuotaStore {
	/** The user's row, or null when an administrator never set one. */
	get(userId: string): Promise<UserQuotaRow | null>
}

/** UserQuotaStore over AiUserQuota, read as <code>ai_gateway</code> (SELECT is granted in db/ai_schema.sql). */
export class AiUserQuotaRepository implements UserQuotaStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	/**
	 * Reads the user's <code>AiUserQuota</code> row.
	 * @param {string} userId - The verified caller.
	 * @returns {Promise<UserQuotaRow | null>}
	 *
	 * @example <caption>Usage</caption>
	 * await new AiUserQuotaRepository(getAiPool()).get('23127001');
	 *
	 * @example <caption>Result</caption>
	 * { "limit5h": 80000, "limitWeek": null, "aiDisabled": false, "cooldownUntil": null }
	 */
	async get(userId: string): Promise<UserQuotaRow | null> {
		type Row = { limit_5h: number | null, limit_week: number | null, ai_disabled: boolean, cooldown_until: Date | null, pause_cleared_at?: Date | null };
		let rows: Row[];
		try {
			({ rows } = await this.pool.query<Row>(
				`SELECT limit_5h, limit_week, ai_disabled, cooldown_until, pause_cleared_at FROM "AiUserQuota" WHERE user_id = $1`, [userId]));
		} catch (err) {
			// A database before migration 053 has no pause_cleared_at yet.
			if ((err as { code?: string }).code !== '42703') throw err;
			({ rows } = await this.pool.query<Row>(
				`SELECT limit_5h, limit_week, ai_disabled, cooldown_until FROM "AiUserQuota" WHERE user_id = $1`, [userId]));
		}
		const row = rows[0];
		return row ? { limit5h: row.limit_5h, limitWeek: row.limit_week, aiDisabled: row.ai_disabled, cooldownUntil: row.cooldown_until,
			pauseClearedAt: row.pause_cleared_at ?? null } : null;
	}
}
