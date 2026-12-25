import type { Pool, PoolClient } from 'pg';
import { completedTransition, reliableCompletion } from './ParticipationReviewRepository.ts';
import { verificationDeadlineInterval } from '../helper/verificationTime.ts';

export type VerificationNoticeKind = 'reminder' | 'overdue';

/** Check effective privileges and the v22 policies on the shared runtime pool. */
export async function hasVerificationNoticeStorage(pool: Pool) {
	const { rows: [capability] } = await pool.query<{ available: boolean }>(`
		WITH storage AS (
			SELECT to_regclass('public."VerificationNotice"') AS notice,
				to_regclass('public."Notification"') AS notification,
				to_regclass('public."NotificationDelivery"') AS delivery
		)
		SELECT COALESCE(has_column_privilege(notice,'completion_audit_id','SELECT')
			AND has_column_privilege(notice,'kind','SELECT') AND has_column_privilege(notice,'notification_id','SELECT')
			AND (SELECT bool_and(has_column_privilege(notice,col,'INSERT'))
				FROM unnest(ARRAY['activity_id','completion_audit_id','kind','recipient_user_id','due_at','notification_id']) col)
			AND row_security_active(notice)
			AND (SELECT count(*)=2 FROM pg_policy p WHERE p.polrelid=notice AND p.polpermissive
				AND (p.polname,p.polcmd::text) IN (('verification_notice_runtime_read','r'),('verification_notice_runtime_queue','a'))
				AND EXISTS (SELECT FROM unnest(p.polroles) role_oid
					WHERE CASE WHEN role_oid=0 THEN false ELSE pg_has_role(role_oid,'USAGE') END))
			AND has_table_privilege(notification,'SELECT') AND has_table_privilege(notification,'INSERT')
			AND has_table_privilege(delivery,'SELECT') AND has_table_privilege(delivery,'INSERT')
			AND has_table_privilege(delivery,'UPDATE')
			AND NOT row_security_active(notification) AND NOT row_security_active(delivery)
			AND has_sequence_privilege(pg_get_serial_sequence('public."Notification"','notification_id'),'USAGE')
			AND has_sequence_privilege(pg_get_serial_sequence('public."NotificationDelivery"','delivery_id'),'USAGE'),
			false) AS available FROM storage`);
	return capability?.available === true;
}

export async function unconfirmedCompletedActivities(pool: Pool, after: string | null, limit: number) {
	const { rows } = await pool.query<{ activityId: string }>(`SELECT a.activity_id AS "activityId" FROM "Activity" a
		WHERE a.status = 'completed' AND ($1::text IS NULL OR a.activity_id > $1)
		AND NOT EXISTS (SELECT 1 FROM "ParticipationListVersion" v WHERE v.activity_id = a.activity_id)
		ORDER BY a.activity_id LIMIT $2`, [after, limit]);
	return rows.map(row => row.activityId);
}

/** Read after locking Activity. Exact timestamp comparisons preserve PostgreSQL audit precision. */
export async function initialVerificationNoticeWindow(db: PoolClient, activityId: string, now: Date | null) {
	const { rows: [window] } = await db.query<{
		auditId: string; deadlineAt: Date; dueAt: string; kind: VerificationNoticeKind | null;
	}>(`WITH transitions AS (
		SELECT audit_id, ${reliableCompletion} AS completed_at
		FROM "AuditLog" WHERE entity_id = $1 AND ${completedTransition} ORDER BY audit_id LIMIT 2
	), clock AS MATERIALIZED (
		SELECT COALESCE($2::timestamptz, clock_timestamp()) AS now
	), deadline AS (
		SELECT audit_id, now, completed_at + ${verificationDeadlineInterval} AS deadline_at
		FROM transitions CROSS JOIN clock WHERE completed_at <= now AND (SELECT count(*) FROM transitions) = 1
	) SELECT audit_id::text AS "auditId", deadline_at AS "deadlineAt",
		(CASE WHEN now > deadline_at THEN deadline_at ELSE deadline_at - interval '24 hours' END)::text AS "dueAt",
		CASE WHEN now > deadline_at THEN 'overdue' WHEN now >= deadline_at - interval '24 hours' THEN 'reminder' END AS kind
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
		(recipient_user_id, activity_id, type, message, target_type, target_id) VALUES ($1,$2,$3,$4,'activity',$2)
		RETURNING notification_id::text AS "notificationId"`, [recipient, activityId, `participation_verification_${kind}`, message]);
	await db.query(`INSERT INTO "VerificationNotice"
		(activity_id, completion_audit_id, kind, recipient_user_id, due_at, notification_id) VALUES ($1,$2,$3,$4,$5,$6)`,
		[activityId, auditId, kind, recipient, dueAt, row.notificationId]);
	await db.query(`INSERT INTO "NotificationDelivery" (notification_id, channel) VALUES ($1, 'email')`, [row.notificationId]);
	return row.notificationId;
}
