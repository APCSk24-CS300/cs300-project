import type { Pool, PoolClient } from 'pg';
import { completedTransition, reliableCompletion } from './ParticipationReviewRepository.ts';
import { verificationDeadlineInterval } from '../helper/verificationTime.ts';

export type VerificationNoticeKind = 'reminder' | 'overdue';

export async function unconfirmedCompletedActivities(pool: Pool, after: string | null, limit: number) {
	const { rows } = await pool.query<{ activityId: string }>(`SELECT a.activity_id AS "activityId" FROM "Activity" a
		WHERE a.status = 'completed' AND ($1::text IS NULL OR a.activity_id > $1)
		AND NOT EXISTS (SELECT 1 FROM "ParticipationListVersion" v WHERE v.activity_id = a.activity_id)
		ORDER BY a.activity_id LIMIT $2`, [after, limit]);
	return rows.map(row => row.activityId);
}

/** Read after locking Activity. Exact timestamp comparisons preserve PostgreSQL audit precision. */
export async function initialVerificationNoticeWindow(db: PoolClient, activityId: string, now: Date) {
	const { rows: [window] } = await db.query<{
		auditId: string; deadlineAt: Date; dueAt: string; kind: VerificationNoticeKind | null;
	}>(`WITH transitions AS (
		SELECT audit_id, ${reliableCompletion} AS completed_at
		FROM "AuditLog" WHERE entity_id = $1 AND ${completedTransition} ORDER BY audit_id LIMIT 2
	), deadline AS (
		SELECT audit_id, completed_at + ${verificationDeadlineInterval} AS deadline_at
		FROM transitions WHERE completed_at <= $2::timestamptz AND (SELECT count(*) FROM transitions) = 1
	) SELECT audit_id::text AS "auditId", deadline_at AS "deadlineAt",
		(CASE WHEN $2 > deadline_at THEN deadline_at ELSE deadline_at - interval '24 hours' END)::text AS "dueAt",
		CASE WHEN $2 > deadline_at THEN 'overdue' WHEN $2 >= deadline_at - interval '24 hours' THEN 'reminder' END AS kind
	FROM deadline`, [activityId, now]);
	return window ?? null;
}

export async function existingVerificationNotice(db: PoolClient, auditId: string, kind: VerificationNoticeKind) {
	const { rows: [row] } = await db.query<{ notificationId: string }>(`SELECT notification_id::text AS "notificationId"
		FROM "VerificationNotice" WHERE completion_audit_id = $1 AND kind = $2`, [auditId, kind]);
	return row?.notificationId ?? null;
}

export async function queueVerificationNotice(db: PoolClient, notice: {
	activityId: string; auditId: string; kind: VerificationNoticeKind; recipient: string; message: string; dueAt: string;
}) {
	const { activityId, auditId, kind, recipient, message, dueAt } = notice;
	const { rows: [row] } = await db.query<{ notificationId: string }>(`INSERT INTO "Notification"
		(recipient_user_id, activity_id, type, message) VALUES ($1,$2,$3,$4)
		RETURNING notification_id::text AS "notificationId"`, [recipient, activityId, `participation_verification_${kind}`, message]);
	await db.query(`INSERT INTO "VerificationNotice"
		(activity_id, completion_audit_id, kind, recipient_user_id, due_at, notification_id) VALUES ($1,$2,$3,$4,$5,$6)`,
		[activityId, auditId, kind, recipient, dueAt, row.notificationId]);
	await db.query(`INSERT INTO "NotificationDelivery" (notification_id, channel) VALUES ($1, 'email')`, [row.notificationId]);
	return row.notificationId;
}
