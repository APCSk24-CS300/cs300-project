import type { Pool } from 'pg';
import type {
	NotificationStore,
	NotificationView,
	NotificationPage,
	NotificationDeliveryView,
	QueueNotificationInput,
	NotificationTargetType
} from '../types/Notification.ts';

interface NotificationRow {
	notification_id: string;
	recipient_user_id: string;
	activity_id: string | null;
	announcement_id: string | null;
	appeal_id: string | null;
	event_key: string | null;
	target_type: NotificationTargetType | null;
	target_id: string | null;
	type: string;
	message: string;
	created_at: Date;
	read_at: Date | null;
	delivery_id: string | null;
	delivery_notification_id: string | null;
	channel: 'email' | null;
	delivery_status: NotificationDeliveryView['status'] | null;
	attempt_count: number | null;
	last_error: string | null;
	sent_at: Date | null;
}

function view(row: NotificationRow): NotificationView {
	const delivery = row.delivery_id
		? {
			deliveryId: row.delivery_id,
			notificationId: row.delivery_notification_id!,
			channel: 'email' as const,
			status: row.delivery_status!,
			attemptCount: row.attempt_count ?? 0,
			lastError: row.last_error,
			sentAt: row.sent_at?.toISOString() ?? null
		}
		: null;
	return {
		notificationId: row.notification_id,
		recipientUserId: row.recipient_user_id,
		activityId: row.activity_id,
		announcementId: row.announcement_id,
		appealId: row.appeal_id,
		eventKey: row.event_key,
		targetType: row.target_type,
		targetId: row.target_id,
		type: row.type,
		message: row.message,
		createdAt: row.created_at.toISOString(),
		readAt: row.read_at?.toISOString() ?? null,
		delivery
	};
}

const SELECT_NOTIFICATIONS = `
	SELECT n.notification_id::text, n.recipient_user_id, n.activity_id,
	       n.announcement_id::text, n.appeal_id::text, n.event_key, n.target_type, n.target_id,
	       n.type, n.message, n.created_at, n.read_at,
	       d.delivery_id::text AS delivery_id, d.notification_id::text AS delivery_notification_id,
	       d.channel, d.status AS delivery_status, d.attempt_count, d.last_error, d.sent_at
	FROM "Notification" n
	LEFT JOIN "NotificationDelivery" d ON d.notification_id=n.notification_id AND d.channel='email'`;

export class NotificationRepository implements NotificationStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async list(recipientUserId: string, page: number, limit: number, unreadOnly: boolean): Promise<NotificationPage> {
		const offset = (page - 1) * limit;
		const where = unreadOnly
			? 'n.recipient_user_id=$1 AND n.read_at IS NULL'
			: 'n.recipient_user_id=$1';
		const { rows } = await this.pool.query<NotificationRow>(
			`${SELECT_NOTIFICATIONS} WHERE ${where} ORDER BY n.created_at DESC, n.notification_id DESC LIMIT $2 OFFSET $3`,
			[recipientUserId, limit, offset]
		);
		const [{ rows: countRows }, { rows: unreadRows }] = await Promise.all([
			this.pool.query<{ total: string }>(`SELECT count(*)::text AS total FROM "Notification" n WHERE ${where}`, [recipientUserId]),
			this.pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM "Notification" n WHERE n.recipient_user_id=$1 AND n.read_at IS NULL`, [recipientUserId])
		]);
		return {
			items: rows.map(view),
			page,
			limit,
			total: Number(countRows[0]?.total ?? 0),
			unreadCount: Number(unreadRows[0]?.count ?? 0)
		};
	}

	async unreadCount(recipientUserId: string): Promise<number> {
		const { rows } = await this.pool.query<{ count: string }>(
			`SELECT count(*)::text AS count FROM "Notification" WHERE recipient_user_id=$1 AND read_at IS NULL`,
			[recipientUserId]
		);
		return Number(rows[0]?.count ?? 0);
	}

	async markRead(recipientUserId: string, notificationId: string): Promise<NotificationView | null> {
		await this.pool.query(
			`UPDATE "Notification" SET read_at=COALESCE(read_at, CURRENT_TIMESTAMP)
			 WHERE recipient_user_id=$1 AND notification_id=$2::bigint`,
			[recipientUserId, notificationId]
		);
		const { rows } = await this.pool.query<NotificationRow>(
			`${SELECT_NOTIFICATIONS} WHERE n.recipient_user_id=$1 AND n.notification_id=$2::bigint`,
			[recipientUserId, notificationId]
		);
		return rows[0] ? view(rows[0]) : null;
	}

	async retryEmail(recipientUserId: string, notificationId: string): Promise<NotificationDeliveryView | null> {
		const { rows } = await this.pool.query<NotificationRow>(
			`${SELECT_NOTIFICATIONS} WHERE n.recipient_user_id=$1 AND n.notification_id=$2::bigint`,
			[recipientUserId, notificationId]
		);
		if (!rows[0]?.delivery_id) return null;
		const delivery = view(rows[0]).delivery!;
		if (delivery.status === 'sent') return delivery;
		if (delivery.attemptCount >= 3) return delivery;
		const nextAttempt = delivery.attemptCount + 1;
		const nextStatus = nextAttempt >= 3 ? 'exhausted' : 'retrying';
		const nextError = nextAttempt >= 3 ? 'External email retry limit reached' : null;
		const { rows: updated } = await this.pool.query<{
			delivery_id: string; notification_id: string; channel: 'email'; status: NotificationDeliveryView['status'];
			attempt_count: number; last_error: string | null; sent_at: Date | null
		}>(
			`UPDATE "NotificationDelivery"
			 SET status=$2, attempt_count=$3, last_error=$4
			 WHERE notification_id=$1::bigint AND channel='email'
			 RETURNING delivery_id::text, notification_id::text, channel, status, attempt_count, last_error, sent_at`,
			[notificationId, nextStatus, nextAttempt, nextError]
		);
		const row = updated[0];
		return row ? {
			deliveryId: row.delivery_id,
			notificationId: row.notification_id,
			channel: row.channel,
			status: row.status,
			attemptCount: row.attempt_count,
			lastError: row.last_error,
			sentAt: row.sent_at?.toISOString() ?? null
		} : null;
	}

	async queue(input: QueueNotificationInput): Promise<boolean> {
		return (await this.queueMany([input])) === 1;
	}

	async queueMany(inputs: QueueNotificationInput[]): Promise<number> {
		if (inputs.length === 0) return 0;
		const client = await this.pool.connect();
		try {
			await client.query('BEGIN');
			let created = 0;
			for (const input of inputs) {
				const { rows } = await client.query<{ notification_id: string }>(
					`INSERT INTO "Notification"
					 (recipient_user_id, activity_id, announcement_id, appeal_id, event_key, target_type, target_id, type, message)
					 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
					 ON CONFLICT (recipient_user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
					 RETURNING notification_id::text`,
					[
						input.recipientUserId,
						input.activityId ?? null,
						input.announcementId ?? null,
						input.appealId ?? null,
						input.eventKey,
						input.targetType ?? null,
						input.targetId ?? null,
						input.type,
						input.message
					]
				);
				if (rows[0]) {
					await client.query(
						`INSERT INTO "NotificationDelivery" (notification_id, channel)
						 VALUES ($1::bigint, 'email') ON CONFLICT (notification_id, channel) DO NOTHING`,
						[Number(rows[0].notification_id)]
					);
					created++;
				}
			}
			await client.query('COMMIT');
			return created;
		} catch (error) {
			await client.query('ROLLBACK');
			throw error;
		} finally {
			client.release();
		}
	}

	async resolveRecipients(input: {
		activityId?: string;
		includeConfirmed?: boolean;
		includeWaitlisted?: boolean;
		includeFollowers?: boolean;
		requestOwnerId?: string;
		managerUserId?: string;
	}): Promise<string[]> {
		const users = new Set<string>();
		if (input.requestOwnerId) users.add(input.requestOwnerId);
		if (input.managerUserId) users.add(input.managerUserId);
		if (input.activityId) {
			const statuses: string[] = [];
			if (input.includeConfirmed) statuses.push('confirmed');
			if (input.includeWaitlisted) statuses.push('waitlisted');
			if (statuses.length > 0) {
				const { rows } = await this.pool.query<{ user_id: string }>(
					`SELECT user_id FROM "Registration"
					 WHERE activity_id=$1 AND status = ANY($2::text[])`,
					[input.activityId, statuses]
				);
				rows.forEach(row => users.add(row.user_id));
			}
			if (input.includeFollowers) {
				const { rows } = await this.pool.query<{ user_id: string }>(
					`SELECT user_id FROM "ActivityFollow" WHERE activity_id=$1`,
					[input.activityId]
				);
				rows.forEach(row => users.add(row.user_id));
			}
		}
		return [...users];
	}

	async resolveTarget(recipientUserId: string, targetType: NotificationTargetType, targetId: string): Promise<boolean> {
		switch (targetType) {
			case 'activity':
			case 'announcement':
				return (await this.pool.query<{ exists: boolean }>(
					`SELECT EXISTS(
						SELECT 1 FROM "Activity" a
						WHERE a.activity_id=$1 AND a.status IN ('published','ongoing','completed','cancelled')
					) AS exists`,
					[targetId]
				)).rows[0]?.exists ?? false;
			case 'registration':
			case 'waiting_list':
				return (await this.pool.query<{ exists: boolean }>(
					`SELECT EXISTS(
						SELECT 1 FROM "Registration" r
						WHERE r.activity_id=$1 AND r.user_id=$2
					) AS exists`,
					[targetId, recipientUserId]
				)).rows[0]?.exists ?? false;
			case 'request':
			case 'appeal':
				return (await this.pool.query<{ exists: boolean }>(
					`SELECT EXISTS(
						SELECT 1 FROM "Appeal" a
						WHERE a.appeal_id=$1::bigint
						  AND (a.submitted_by_user_id=$2 OR EXISTS(
							SELECT 1 FROM "RequestAssignment" ra
							WHERE ra.appeal_id=a.appeal_id AND ra.manager_user_id=$2 AND ra.ended_at IS NULL
						  ))
					) AS exists`,
					[targetId, recipientUserId]
				)).rows[0]?.exists ?? false;
			case 'participation_verification':
				return (await this.pool.query<{ exists: boolean }>(
					`SELECT EXISTS(
						SELECT 1 FROM "Participation" p
						WHERE p.participation_id=$1::bigint
						  AND p.verified_by_user_id=$2
					) AS exists`,
					[targetId, recipientUserId]
				)).rows[0]?.exists ?? false;
		}
	}

	async markDeliverySent(notificationId: string): Promise<NotificationDeliveryView | null> {
		const { rows } = await this.pool.query<{
			delivery_id: string; notification_id: string; channel: 'email';
			status: NotificationDeliveryView['status']; attempt_count: number;
			last_error: string | null; sent_at: Date | null
		}>(
			`UPDATE "NotificationDelivery"
			 SET status='sent', sent_at=CURRENT_TIMESTAMP, last_error=NULL
			 WHERE notification_id=$1::bigint AND channel='email'
			 RETURNING delivery_id::text, notification_id::text, channel, status,
			           attempt_count, last_error, sent_at`,
			[notificationId]
		);
		const row = rows[0];
		return row ? {
			deliveryId: row.delivery_id,
			notificationId: row.notification_id,
			channel: row.channel,
			status: row.status,
			attemptCount: row.attempt_count,
			lastError: row.last_error,
			sentAt: row.sent_at?.toISOString() ?? null
		} : null;
	}
}
