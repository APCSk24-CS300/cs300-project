import type { PoolClient } from 'pg';
import { createHash } from 'node:crypto';
import { NOTICE_TYPES } from '../helper/notificationNotices.ts';
import { RequestError, type RequestScope } from '../middleware/RequireRequestAccess.ts';

export type RequestStatus = 'pending_assignment' | 'pending_review' | 'under_review' |
	'additional_information_required' | 'approved' | 'rejected' | 'withdrawn';
export type RequestSubject =
	| { kind: 'external_recognition'; category: string; subject: string }
	| { kind: 'activity_score_appeal'; activityId: string; registrationId: string; baseAwardSubject: string; relatedRef?: string }
	| { kind: 'non_activity_score_appeal'; policySubject: string; claim: 'missing' | 'incorrect' | 'revoke'; disputedResultRef?: string };

export type ManagedRequest = {
	id: string;
	appealId: string | null;
	ownerId: string;
	kind: RequestSubject['kind'];
	semesterId: number;
	activityId: string | null;
	status: RequestStatus;
	version: number;
	revision: number;
	submittedAt: Date;
};

export type RequestAssignment = { id: string; managerId: string; scope: RequestScope };
export type ReplayKey = { actorId: string; operation: string; target: string; key: string; fingerprint: string };

const ID = /^(m-)?([1-9][0-9]{0,18})$/;
const MAX_ID = '9223372036854775807';
const headColumns = `request_id::text AS id, appeal_id::text AS "appealId", owner_id AS "ownerId", kind,
	semester_id AS "semesterId", activity_id AS "activityId", status, version, current_revision AS revision,
	submitted_at AS "submittedAt"`;

export function parseRequestId(value: string) {
	const match = ID.exec(value);
	if (!match || (match[2].length === MAX_ID.length && match[2] > MAX_ID)) return null;
	return { namespace: match[1] ? 'managed' as const : 'appeal' as const, id: match[2] };
}

export function publicRequestId(head: Pick<ManagedRequest, 'id' | 'appealId'>) {
	return head.appealId ?? `m-${head.id}`;
}

export function requestIsTerminal(status: RequestStatus) {
	return status === 'approved' || status === 'rejected' || status === 'withdrawn';
}

export async function readManagedRequest(db: PoolClient, publicId: string, lock = false) {
	const identity = parseRequestId(publicId);
	if (!identity) return null;
	const predicate = identity.namespace === 'managed' ? 'request_id = $1 AND appeal_id IS NULL' : 'appeal_id = $1';
	return (await db.query<ManagedRequest>(
		`SELECT ${headColumns} FROM "ManagedRequest" WHERE ${predicate} ${lock ? 'FOR UPDATE' : ''}`, [identity.id]
	)).rows[0] ?? null;
}

export async function insertManagedRequest(db: PoolClient, owner: string, semesterId: number, subject: RequestSubject) {
	const external = subject.kind === 'external_recognition' ? subject : undefined;
	const activity = subject.kind === 'activity_score_appeal' ? subject : undefined;
	const policy = subject.kind === 'non_activity_score_appeal' ? subject : undefined;
	return (await db.query<ManagedRequest>(`INSERT INTO "ManagedRequest"
		(owner_id, semester_id, kind, external_category, external_subject, activity_id, registration_id, base_award_subject,
		 related_ref, policy_subject, claim, disputed_result_ref, status)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending_assignment') RETURNING ${headColumns}`,
	[owner, semesterId, subject.kind, external?.category, external?.subject, activity?.activityId, activity?.registrationId,
		activity?.baseAwardSubject, activity?.relatedRef, policy?.policySubject, policy?.claim, policy?.disputedResultRef])).rows[0];
}

export async function currentRequestAssignment(db: PoolClient, requestId: string): Promise<RequestAssignment | null> {
	const { rows: [row] } = await db.query<{ id: string; managerId: string; activityId: string | null; facultyId: string }>(
		`SELECT assignment_id::text AS id, manager_id AS "managerId", activity_id AS "activityId", faculty_id AS "facultyId"
		 FROM "ManagedRequestAssignment" WHERE request_id = $1 AND ended_at IS NULL`, [requestId]
	);
	if (!row) return null;
	return { id: row.id, managerId: row.managerId, scope: row.activityId === null
		? { kind: 'faculty', id: row.facultyId } : { kind: 'activity', id: row.activityId } };
}

export async function outstandingRequestPrompt(db: PoolClient, id: string) {
	return (await db.query<{ id: string }>(
		`SELECT prompt_id::text AS id FROM "RequestInformationPrompt" WHERE request_id = $1 AND closed_at IS NULL`, [id]
	)).rows[0] ?? null;
}

export async function advanceRequest(db: PoolClient, head: ManagedRequest, status: RequestStatus, revision = head.revision) {
	return (await db.query<ManagedRequest>(`UPDATE "ManagedRequest" SET
		status = $2, version = version + 1, current_revision = $3,
		withdrawn_at = CASE WHEN $2 = 'withdrawn' THEN clock_timestamp() END,
		next_routing_at = CASE WHEN $2 IN ('approved','rejected','withdrawn') THEN NULL ELSE next_routing_at END
		WHERE request_id = $1 RETURNING ${headColumns}`, [head.id, status, revision])).rows[0];
}

export function requestFingerprint(value: unknown): string {
	const json = JSON.stringify(value, (_key, entry: unknown) => {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
		return Object.fromEntries(Object.entries(entry).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
	});
	return createHash('sha256').update(json).digest('hex');
}

export async function lockRequestReplay<T extends object>(db: PoolClient, replay: ReplayKey): Promise<T | null> {
	if (!replay.key.trim() || replay.key.length > 512) {
		throw new RequestError(400, 'VALIDATION_FAILED', 'Provide a valid idempotency key');
	}
	const parts = [replay.actorId, replay.operation, replay.target, replay.key];
	await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 102023))`, [JSON.stringify(parts)]);
	const { rows: [row] } = await db.query<{ fingerprint: string; result: T }>(
		`SELECT fingerprint, result FROM "RequestReplayReceipt"
		 WHERE actor_id=$1 AND operation=$2 AND target_key=$3 AND idempotency_key=$4`, parts
	);
	if (!row) return null;
	if (row.fingerprint !== replay.fingerprint) {
		throw new RequestError(409, 'IDEMPOTENCY_CONFLICT', 'This key already belongs to a different operation');
	}
	return row.result;
}

export async function saveRequestReplay(db: PoolClient, replay: ReplayKey, result: object, head?: ManagedRequest) {
	await db.query(`INSERT INTO "RequestReplayReceipt"
		(actor_id, operation, target_key, idempotency_key, fingerprint, request_id, version, result)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
	[replay.actorId, replay.operation, replay.target, replay.key, replay.fingerprint, head?.id, head?.version, JSON.stringify(result)]);
}

export async function writeRequestNotice(db: PoolClient, head: ManagedRequest, stableChangeId: string, kind: string, recipient: string) {
	const eventKey = `request:${stableChangeId}:${kind}`;
	const type = kind === 'filed' ? NOTICE_TYPES.requestSubmitted : kind === 'assigned' ? NOTICE_TYPES.requestAssigned
		: ['approve','reject','already_reflected'].includes(kind) ? NOTICE_TYPES.requestDecision : NOTICE_TYPES.requestUpdated;
	const { rows: [row] } = await db.query<{ id: string }>(`INSERT INTO "Notification"
		(recipient_user_id, appeal_id, event_key, type, message)
		VALUES ($1,$2,$3,$4,'Yêu cầu đã được cập nhật.')
		ON CONFLICT (recipient_user_id,event_key) WHERE event_key IS NOT NULL DO NOTHING
		RETURNING notification_id::text AS id`,
	[recipient,head.appealId,eventKey,type]);
	if (!row) {
		const existing = await db.query(`SELECT FROM "RequestNoticeCorrelation" c JOIN "Notification" n USING(notification_id)
			JOIN "NotificationDelivery" d USING(notification_id)
			WHERE n.recipient_user_id=$1 AND n.event_key=$2 AND c.request_id=$3 AND c.stable_change_id=$4
				AND c.notice_kind=$5 AND c.recipient_user_id=$1 AND d.channel='email'`,[recipient,eventKey,head.id,stableChangeId,kind]);
		if (!existing.rowCount) throw new Error('Request notice is missing its durable correlation or delivery intent');
		return;
	}
	await db.query(`INSERT INTO "RequestNoticeCorrelation"
		(request_id, notification_id, stable_change_id, notice_kind, recipient_user_id) VALUES($1,$2,$3,$4,$5)`,
	[head.id, row.id, stableChangeId, kind, recipient]);
	await db.query(`INSERT INTO "NotificationDelivery"(notification_id, channel) VALUES ($1,'email')`, [row.id]);
}
