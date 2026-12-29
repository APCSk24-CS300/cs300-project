import type { Pool } from 'pg';
import { EFFECTIVE_PERMISSION_JOINS } from './effectivePermissions.ts';

export interface FlagReviewerStore {
	/** Active accounts holding <code>ai.flags.review</code> that have no unread notification of this type. */
	reviewersToNotify(notificationType: string): Promise<string[]>
}

/** Finds who to tell about a new AI flag, over the main pool (it reads User, UserPermission and Notification). */
export class AiFlagReviewerRepository implements FlagReviewerStore {
	private readonly pool: Pick<Pool, 'query'>;

	constructor(pool: Pick<Pool, 'query'>) {
		this.pool = pool;
	}

	/**
	 * Lists the reviewers to notify: active accounts whose effective permissions include <code>ai.flags.review</code> (spec 008 FR-006), leaving out those who still have an unread notification of the given type, so a burst of flags sends each reviewer one notice.
	 * @param {string} notificationType - <code>Notification.type</code> of the AI flag notice.
	 * @returns {Promise<string[]>} User IDs.
	 *
	 * @example <caption>Result</caption>
	 * ['SEED-ADMIN']
	 */
	async reviewersToNotify(notificationType: string): Promise<string[]> {
		const { rows } = await this.pool.query<{ user_id: string }>(
			`SELECT DISTINCT u.user_id FROM "User" u
			 JOIN "UserRole" ur ON ur.user_id = u.user_id
			 ${EFFECTIVE_PERMISSION_JOINS}
			 WHERE p.code = 'ai.flags.review' AND u.is_active IS DISTINCT FROM FALSE
			   AND NOT EXISTS (SELECT 1 FROM "Notification" n
			                   WHERE n.recipient_user_id = u.user_id AND n.type = $1 AND n.read_at IS NULL)
			 ORDER BY u.user_id`,
			[notificationType]);
		return rows.map(r => r.user_id);
	}
}
