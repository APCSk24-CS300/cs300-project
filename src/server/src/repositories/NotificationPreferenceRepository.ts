import type { Pool } from 'pg';
import type { NotificationPreferenceStore } from '../types/Notification.ts';
import { withDefaults, type NotificationPreferences } from '../helper/notificationPreferences.ts';

interface Row { user_id: string; matrix: unknown; mark_read_on_open: boolean }

export class NotificationPreferenceRepository implements NotificationPreferenceStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async get(userId: string): Promise<NotificationPreferences> {
		return (await this.getMany([userId])).get(userId) ?? withDefaults(null);
	}

	/** Users without a saved row are absent from the map; callers apply the defaults. */
	async getMany(userIds: string[]): Promise<Map<string, NotificationPreferences>> {
		const result = new Map<string, NotificationPreferences>();
		if (userIds.length === 0) return result;
		const { rows } = await this.pool.query<Row>(
			`SELECT user_id, matrix, mark_read_on_open FROM "NotificationPreference" WHERE user_id = ANY($1::text[])`,
			[userIds]
		);
		for (const row of rows) result.set(row.user_id, withDefaults({ matrix: row.matrix, markReadOnOpen: row.mark_read_on_open }));
		return result;
	}

	async save(userId: string, preferences: NotificationPreferences): Promise<void> {
		await this.pool.query(
			`INSERT INTO "NotificationPreference" (user_id, matrix, mark_read_on_open, updated_at)
			 VALUES ($1, $2::jsonb, $3, now())
			 ON CONFLICT (user_id) DO UPDATE SET matrix = EXCLUDED.matrix, mark_read_on_open = EXCLUDED.mark_read_on_open, updated_at = now()`,
			[userId, JSON.stringify(preferences.matrix), preferences.markReadOnOpen]
		);
	}
}
