import type { Pool } from 'pg';
import type { BarName, UsageCharge, UsageWindowRow, UsageWindowStore } from '../ai/limits/UsageBars.ts';

/** UsageWindowStore over AiUsageWindow, as <code>ai_gateway</code> (SELECT, INSERT, UPDATE are granted in db/ai_schema.sql). */
export class AiUsageWindowRepository implements UsageWindowStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	/**
	 * Reads the user's two bar rows (none, one or both).
	 * @param {string} userId - The verified caller.
	 * @returns {Promise<UsageWindowRow[]>}
	 *
	 * @example <caption>Result</caption>
	 * [{ "windowType": "5h", "windowStart": "2026-12-21T02:00:00.000Z", "windowEnd": "2026-12-21T07:00:00.000Z", "unitsUsed": 14200, "requests": 9 }]
	 */
	async read(userId: string): Promise<UsageWindowRow[]> {
		const { rows } = await this.pool.query<{ window_type: BarName, window_start: Date, window_end: Date, units_used: number, requests: number }>(
			`SELECT window_type, window_start, window_end, units_used, requests FROM "AiUsageWindow" WHERE user_id = $1`, [userId]);
		return rows.map(r => ({ windowType: r.window_type, windowStart: r.window_start, windowEnd: r.window_end,
			unitsUsed: r.units_used, requests: r.requests }));
	}

	/**
	 * Adds one request's units to both bars in one transaction. Each row is upserted with <code>INSERT ... ON CONFLICT DO UPDATE</code>, which takes the row lock, so two requests of the same user never lose an update. A bar whose window has ended starts again: the 5-hour bar at <code>charge.now</code>, the weekly bar at the current Monday 00:00 Asia/Saigon.
	 * @param {string} userId - The verified caller.
	 * @param {UsageCharge} charge - The time, the units and the windows a new row would get.
	 * @returns {Promise<void>}
	 *
	 * @example <caption>Usage</caption>
	 * await repo.add('23127001', { now, units: 1200, fiveHourEnd, weekStart, weekEnd });
	 */
	async add(userId: string, charge: UsageCharge): Promise<void> {
		const client = await this.pool.connect();
		let discard = false;
		try {
			await client.query('BEGIN');
			const upsert = `INSERT INTO "AiUsageWindow" (user_id, window_type, window_start, window_end, units_used, requests)
				VALUES ($1, $2, $3, $4, $5, 1)
				ON CONFLICT (user_id, window_type) DO UPDATE SET
					window_start = CASE WHEN "AiUsageWindow".window_end <= $6 THEN EXCLUDED.window_start ELSE "AiUsageWindow".window_start END,
					window_end   = CASE WHEN "AiUsageWindow".window_end <= $6 THEN EXCLUDED.window_end ELSE "AiUsageWindow".window_end END,
					units_used   = CASE WHEN "AiUsageWindow".window_end <= $6 THEN EXCLUDED.units_used ELSE "AiUsageWindow".units_used + EXCLUDED.units_used END,
					requests     = CASE WHEN "AiUsageWindow".window_end <= $6 THEN 1 ELSE "AiUsageWindow".requests + 1 END`;
			await client.query(upsert, [userId, '5h', charge.now, charge.fiveHourEnd, charge.units, charge.now]);
			await client.query(upsert, [userId, 'week', charge.weekStart, charge.weekEnd, charge.units, charge.now]);
			await client.query('COMMIT');
		} catch (err) {
			try { await client.query('ROLLBACK'); } catch { discard = true; }
			throw err;
		} finally {
			client.release(discard);
		}
	}
}
