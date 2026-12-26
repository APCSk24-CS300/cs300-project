import type { Pool } from 'pg';
import { managedRequestNoticePattern } from '../helper/notificationNotices.ts';
import { hasVerificationNoticeAccess } from '../services/Function7Access.ts';
import { withTransaction } from './AdminAudit.ts';
import type {
	NotificationStore,
	NotificationView,
	NotificationPage,
	NotificationDeliveryView,
	ClaimedNotificationDelivery,
	EmailDeliveryResult,
	EmailDeliveryScope,
	RegisteredReminderRecipient,
	RegistrationConfirmationRecipient,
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
	last_attempt_at: Date | null;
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
			sentAt: row.sent_at?.toISOString() ?? null,
			lastAttemptAt: row.last_attempt_at?.toISOString() ?? null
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
	       d.channel, d.status AS delivery_status, d.attempt_count, d.last_error, d.sent_at, d.last_attempt_at
	FROM "Notification" n
	LEFT JOIN "NotificationDelivery" d ON d.notification_id=n.notification_id AND d.channel='email'`;
const managedNotice = `coalesce(n.event_key ~ '${managedRequestNoticePattern}',false)`;
const registeredReminder = `starts_with(coalesce(n.event_key,''), 'activity_reminder:')`;
const registeredActivityEmail = `(n.type='registration_confirmed' OR ${registeredReminder})`;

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

	async getOwned(recipientUserId: string, notificationId: string): Promise<NotificationView | null> {
		const { rows } = await this.pool.query<NotificationRow>(
			`${SELECT_NOTIFICATIONS} WHERE n.recipient_user_id=$1 AND n.notification_id=$2::bigint`,
			[recipientUserId, notificationId]
		);
		return rows[0] ? view(rows[0]) : null;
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

	async claimOwnedEmailDelivery(recipientUserId: string, notificationId: string, includeManagedRequests = false): Promise<ClaimedNotificationDelivery | null> {
		const { rows } = await this.pool.query<ClaimedNotificationDelivery>(
			`UPDATE "NotificationDelivery" d
			 SET status='retrying', attempt_count=d.attempt_count+1, last_attempt_at=CURRENT_TIMESTAMP,
			     claim_token=gen_random_uuid()::text, claimed_until=CURRENT_TIMESTAMP + INTERVAL '2 minutes', last_error=NULL
			 FROM "Notification" n
			 WHERE d.notification_id=n.notification_id AND n.recipient_user_id=$1
			   AND d.notification_id=$2::bigint AND d.channel='email'
			   AND ($3 OR NOT ${managedNotice})
			   AND d.status IN ('pending','retrying') AND d.attempt_count<3
			   AND (d.claimed_until IS NULL OR d.claimed_until<=CURRENT_TIMESTAMP)
			 RETURNING d.delivery_id::text AS "deliveryId", d.notification_id::text AS "notificationId",
			           n.recipient_user_id AS "recipientUserId", n.type, n.message, n.event_key AS "eventKey",
			           d.attempt_count AS "attemptCount", d.claim_token AS "claimToken"`,
			[recipientUserId, notificationId,includeManagedRequests]
		);
		return rows[0] ?? null;
	}

	async claimPendingEmailDeliveries(limit: number, includeManagedRequests = false, scope: EmailDeliveryScope = 'all', testRecipient?: string): Promise<ClaimedNotificationDelivery[]> {
		await this.pool.query(
			`UPDATE "NotificationDelivery" SET status='exhausted',
			 last_error=COALESCE(NULLIF(last_error,''),'Final email attempt lease expired'), claim_token=NULL, claimed_until=NULL
			 WHERE status='retrying' AND attempt_count>=3 AND claimed_until<=CURRENT_TIMESTAMP`
		);
		const { rows } = await this.pool.query<ClaimedNotificationDelivery>(
			`WITH candidates AS (
				 SELECT d.delivery_id FROM "NotificationDelivery" d JOIN "Notification" n USING (notification_id)
				 WHERE d.channel='email' AND d.status IN ('pending','retrying') AND d.attempt_count<3
				   AND (d.claimed_until IS NULL OR d.claimed_until<=CURRENT_TIMESTAMP)
				   AND ($3 = 'all' OR (${registeredActivityEmail} = ($3 = 'registered-activities')))
				   AND ($4::text IS NULL OR EXISTS (
				     SELECT 1 FROM "User" u WHERE u.user_id=n.recipient_user_id AND lower(u.email)=$4
				   ))
				   AND (NOT ${managedNotice} OR ($2 AND (d.claim_token IS NOT NULL OR d.last_attempt_at IS NULL OR
				     d.last_attempt_at + GREATEST(1,d.attempt_count) * INTERVAL '30 seconds' <= CURRENT_TIMESTAMP)))
				 ORDER BY CASE WHEN ${managedNotice} THEN d.last_attempt_at END NULLS FIRST,d.delivery_id
				 LIMIT $1 FOR UPDATE OF d SKIP LOCKED
			 )
			 UPDATE "NotificationDelivery" d
			 SET status='retrying', attempt_count=d.attempt_count+1, last_attempt_at=CURRENT_TIMESTAMP,
			     claim_token=gen_random_uuid()::text, claimed_until=CURRENT_TIMESTAMP + INTERVAL '2 minutes', last_error=NULL
			 FROM candidates c, "Notification" n
			 WHERE d.delivery_id=c.delivery_id AND n.notification_id=d.notification_id
			 RETURNING d.delivery_id::text AS "deliveryId", d.notification_id::text AS "notificationId",
			           n.recipient_user_id AS "recipientUserId", n.type, n.message, n.event_key AS "eventKey",
			           d.attempt_count AS "attemptCount", d.claim_token AS "claimToken"`,
			[Math.max(1, Math.min(500, limit)),includeManagedRequests,scope,testRecipient ?? null]
		);
		return rows;
	}

	async getRegistrationConfirmationRecipient(notificationId: string, recipientUserId: string): Promise<RegistrationConfirmationRecipient | null> {
		const { rows } = await this.pool.query<RegistrationConfirmationRecipient>(
			`SELECT u.email, a.title, n.created_at AS "queuedAt"
			 FROM "Notification" n
			 JOIN "User" u ON u.user_id = n.recipient_user_id
			 JOIN "Activity" a ON a.activity_id = n.activity_id
			 WHERE n.notification_id=$1::bigint AND n.recipient_user_id=$2 AND u.is_active IS TRUE
			   AND n.type='registration_confirmed'
			   AND EXISTS (
			     SELECT 1 FROM "Registration" r
			     WHERE r.activity_id=a.activity_id AND r.user_id=u.user_id AND r.status='confirmed'
			       AND n.event_key IN (
			         'registration_confirmed:' || r.registration_id::text,
			         'registration_confirmed:' || a.activity_id || ':' || u.user_id
			       )
			   )`,
			[notificationId, recipientUserId]
		);
		return rows[0] ?? null;
	}

	async getRegisteredReminderRecipient(notificationId: string, recipientUserId: string): Promise<RegisteredReminderRecipient | null> {
		const { rows } = await this.pool.query<RegisteredReminderRecipient>(
			`SELECT u.email, a.title, first_session.starts_at AS "startsAt", n.created_at AS "queuedAt"
			 FROM "Notification" n
			 JOIN "User" u ON u.user_id = n.recipient_user_id
			 JOIN "Activity" a ON a.activity_id = n.activity_id
			 JOIN LATERAL (
			   SELECT min(starts_at) AS starts_at FROM "ActivitySchedule" WHERE activity_id=a.activity_id
			 ) first_session ON true
			 WHERE n.notification_id=$1::bigint AND n.recipient_user_id=$2 AND u.is_active IS TRUE
			   AND n.type='activity_reminder' AND ${registeredReminder}
			   AND a.status IN ('published','ongoing')
			   AND first_session.starts_at > CURRENT_TIMESTAMP
			   AND first_session.starts_at <= CURRENT_TIMESTAMP + INTERVAL '72 hours'
			   AND EXISTS (
			     SELECT 1 FROM "Registration" r
			     WHERE r.activity_id=a.activity_id AND r.user_id=u.user_id AND r.status='confirmed'
			   )`,
			[notificationId, recipientUserId]
		);
		return rows[0] ?? null;
	}

	/** Release an unsent claim without spending the recipient's delivery budget. */
	async deferRequestEmailAttempt(notificationId: string, claimToken: string): Promise<void> {
		await this.pool.query(`UPDATE "NotificationDelivery" d
			SET status=CASE WHEN d.attempt_count=1 THEN 'pending' ELSE 'retrying' END,
				attempt_count=d.attempt_count-1,claim_token=NULL,claimed_until=NULL
			FROM "Notification" n WHERE n.notification_id=d.notification_id AND d.notification_id=$1
				AND d.channel='email' AND d.claim_token=$2 AND d.attempt_count>0 AND ${managedNotice}`,
		[notificationId,claimToken]);
	}

	async listDueActivityReminders(now: Date, windowEnd: Date): Promise<QueueNotificationInput[]> {
		const [{ rows }, { rows: requiredRows }] = await Promise.all([
			this.pool.query<{
				activity_id: string; recipient_user_id: string; title: string
			}>(
				`SELECT DISTINCT a.activity_id, r.user_id AS recipient_user_id, a.title
				 FROM "Registration" r
				 JOIN "Activity" a ON a.activity_id=r.activity_id
				 JOIN LATERAL (SELECT min(s.starts_at) AS starts_at FROM "ActivitySchedule" s WHERE s.activity_id=a.activity_id) first_session ON true
				 WHERE r.status='confirmed' AND a.status IN ('published','ongoing')
				   AND first_session.starts_at > $1 AND first_session.starts_at <= $2
				   AND NOT EXISTS (
					 SELECT 1 FROM "Notification" n
					 WHERE n.recipient_user_id=r.user_id
					   AND n.event_key='activity_reminder:' || a.activity_id || ':' || r.user_id
				   )
				 ORDER BY a.activity_id, r.user_id`,
				[now, windowEnd]
			),
			this.pool.query<{
				activity_id: string; recipient_user_id: string; title: string
			}>(
				`SELECT DISTINCT a.activity_id, st.user_id AS recipient_user_id, a.title
				 FROM "Activity" a
				 JOIN "Student" st ON true
				 WHERE a.status IN ('published','ongoing')
				   AND a.registration_closes_at > $1 AND a.registration_closes_at <= $2
				   AND EXISTS (
					 SELECT 1 FROM "ActivitySchedule" s
					 WHERE s.activity_id=a.activity_id
					   AND COALESCE((to_jsonb(s)->>'is_mandatory')::boolean, false)=true
				   )
				   AND (
					 NOT EXISTS (SELECT 1 FROM "ActivityEligibility" ae WHERE ae.activity_id=a.activity_id)
					 OR EXISTS (SELECT 1 FROM "ActivityEligibility" ae WHERE ae.activity_id=a.activity_id AND ae.faculty_id=st.faculty_id)
				   )
				   AND (
					 NOT EXISTS (SELECT 1 FROM "ActivityEligibleYear" ay WHERE ay.activity_id=a.activity_id)
					 OR EXISTS (SELECT 1 FROM "ActivityEligibleYear" ay WHERE ay.activity_id=a.activity_id AND ay.enrollment_year=(to_jsonb(st)->>'enrollment_year')::int)
				   )
				   AND NOT EXISTS (
					 SELECT 1 FROM "Registration" r
					 WHERE r.activity_id=a.activity_id AND r.user_id=st.user_id
					   AND r.status IN ('confirmed','waitlisted','pending_approval')
				   )
				   AND NOT EXISTS (
					 SELECT 1 FROM "Notification" n
					 WHERE n.recipient_user_id=st.user_id
					   AND n.event_key='required_activity_reminder:' || a.activity_id || ':' || st.user_id
				   )
				 ORDER BY a.activity_id, st.user_id`,
				[now, windowEnd]
			)
		]);
		return [
			...rows.map(row => ({
				recipientUserId: row.recipient_user_id,
				eventKey: `activity_reminder:${row.activity_id}:${row.recipient_user_id}`,
				activityId: row.activity_id,
				targetType: 'activity' as const,
				targetId: row.activity_id,
				type: 'activity_reminder',
				message: `Reminder: ${row.title} starts within 72 hours.`
			})),
			...requiredRows.map(row => ({
				recipientUserId: row.recipient_user_id,
				eventKey: `required_activity_reminder:${row.activity_id}:${row.recipient_user_id}`,
				activityId: row.activity_id,
				targetType: 'activity' as const,
				targetId: row.activity_id,
				type: 'activity_reminder',
				message: `Reminder: Required activity "${row.title}" closes registration within 72 hours.`
			}))
		];
	}

	async finishEmailAttempt(notificationId: string, claimToken: string, result: EmailDeliveryResult): Promise<NotificationDeliveryView | null> {
		const { rows } = await this.pool.query<{
			delivery_id: string; notification_id: string; channel: 'email'; status: NotificationDeliveryView['status'];
			attempt_count: number; last_error: string | null; sent_at: Date | null; last_attempt_at: Date | null
		}>(
			`UPDATE "NotificationDelivery"
			 SET status=CASE WHEN $3::boolean THEN 'sent' WHEN attempt_count>=3 OR NOT $5::boolean THEN 'exhausted' ELSE 'retrying' END,
			     sent_at=CASE WHEN $3::boolean THEN CURRENT_TIMESTAMP ELSE NULL END,
			     last_error=CASE WHEN $3::boolean THEN NULL ELSE COALESCE(NULLIF($4,''),'External Email Service failed') END,
			     claim_token=NULL, claimed_until=NULL
			 WHERE notification_id=$1::bigint AND channel='email' AND claim_token=$2
			 RETURNING delivery_id::text, notification_id::text, channel, status, attempt_count, last_error, sent_at, last_attempt_at`,
			[notificationId, claimToken, result.sent, result.error ?? null, result.retryable !== false]
		);
		const row = rows[0];
		return row ? {
			deliveryId: row.delivery_id, notificationId: row.notification_id, channel: row.channel,
			status: row.status, attemptCount: row.attempt_count, lastError: row.last_error,
			sentAt: row.sent_at?.toISOString() ?? null, lastAttemptAt: row.last_attempt_at?.toISOString() ?? null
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
					if (input.emailEnabled !== false) {
						await client.query(
							`INSERT INTO "NotificationDelivery" (notification_id, channel)
							 VALUES ($1::bigint, 'email') ON CONFLICT (notification_id, channel) DO NOTHING`,
							[Number(rows[0].notification_id)]
						);
					}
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
		includeManagers?: boolean;
	}): Promise<string[]> {
		const statuses = [
			...(input.includeConfirmed ? ['confirmed'] : []),
			...(input.includeWaitlisted ? ['waitlisted'] : [])
		];
		const { rows } = await this.pool.query<{ user_id: string }>(
			`SELECT DISTINCT recipients.user_id FROM (
				 SELECT r.user_id FROM "Registration" r
				 WHERE r.activity_id=$1 AND r.status = ANY($2::text[])
				 UNION ALL
				 SELECT f.user_id FROM "ActivityFollow" f WHERE f.activity_id=$1 AND $3::boolean
				 UNION ALL
				 SELECT am.user_id FROM "ActivityManage" am WHERE am.activity_id=$1 AND $4::boolean
				 UNION ALL
				 SELECT u.user_id FROM "User" u WHERE u.user_id=$5 AND u.is_active IS DISTINCT FROM FALSE
				 UNION ALL
				 SELECT m.user_id FROM "Manager" m JOIN "User" u ON u.user_id=m.user_id
				 WHERE m.user_id=$6 AND u.is_active IS DISTINCT FROM FALSE
			) recipients WHERE recipients.user_id IS NOT NULL`,
			[input.activityId ?? '', statuses, Boolean(input.includeFollowers), Boolean(input.includeManagers), input.requestOwnerId ?? null, input.managerUserId ?? null]
		);
		return rows.map(row => row.user_id);
	}

	resolveVerificationActivity(recipientUserId: string, activityId: string) {
		return withTransaction(this.pool, async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
			return hasVerificationNoticeAccess(db, recipientUserId, activityId, false);
		});
	}

	async resolveTarget(recipientUserId: string, targetType: NotificationTargetType, targetId: string): Promise<boolean> {
		switch (targetType) {
			case 'activity':
			case 'announcement':
				return (await this.pool.query<{ exists: boolean }>(
					`SELECT EXISTS(
						SELECT 1 FROM "Activity" a
						WHERE a.activity_id=$1
						  AND (a.status IN ('published','ongoing','completed') OR
						       (a.status='cancelled' AND EXISTS (
							 SELECT 1 FROM "AuditLog" al WHERE al.entity_type='activity' AND al.entity_id=a.activity_id AND al.action='publish'
						       )))
						  AND (
							EXISTS (SELECT 1 FROM "ActivityManage" am WHERE am.activity_id=a.activity_id AND am.user_id=$2)
							OR EXISTS (
								SELECT 1 FROM "Student" s WHERE s.user_id=$2
								  AND (NOT EXISTS (SELECT 1 FROM "ActivityEligibility" e WHERE e.activity_id=a.activity_id)
								       OR EXISTS (SELECT 1 FROM "ActivityEligibility" e WHERE e.activity_id=a.activity_id AND e.faculty_id=s.faculty_id))
								  AND (NOT EXISTS (SELECT 1 FROM "ActivityEligibleYear" y WHERE y.activity_id=a.activity_id)
								       OR EXISTS (SELECT 1 FROM "ActivityEligibleYear" y WHERE y.activity_id=a.activity_id
								         AND y.enrollment_year=(to_jsonb(s)->>'enrollment_year')::int))
							)
						  )
					) AS exists`,
					[targetId, recipientUserId]
				)).rows[0]?.exists ?? false;
			case 'registration':
			case 'waiting_list':
				return (await this.pool.query<{ exists: boolean }>(
					`SELECT EXISTS(
						SELECT 1 FROM "Registration" r
						WHERE r.activity_id=$1 AND r.user_id=$2
						  AND ($3 <> 'waiting_list' OR r.status IN ('waitlisted','confirmed'))
					) AS exists`,
					[targetId, recipientUserId, targetType]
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

}
