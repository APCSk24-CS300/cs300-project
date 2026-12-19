import type { PoolClient } from 'pg';
import { paged, type PageParams } from '../helper/adminResponses.ts';
import { completedTransition, reliableCompletion, savedParticipationEvidence } from './ParticipationReviewRepository.ts';
import { verificationDeadlineInterval } from '../helper/verificationTime.ts';
import { evaluateSavedParticipation, participationEvidenceKey } from '../services/ParticipationProposal.ts';
import { writeAudit } from './AdminAudit.ts';
import { missing } from '../services/Function7Access.ts';

export type AttendanceListState = 'missing' | 'saved_empty' | 'saved_nonempty';
export type AttendanceResultState = 'incomplete_attendance' | 'pending_verification' | 'verified' | 'pending_reconfirmation';
export type AttendanceListOperation = 'create' | 'add' | 'remove' | 'replace';
export interface AttendanceStudent {
	registrationId: string;
	studentNumber: string;
	studentName: string;
}
interface ActivityRow {
	activityId: string;
	title: string;
	categoryId: string | null;
	organizationName: string;
	completedAt: string | null;
	initialDeadlineAt: string | null;
	initialOverdue: boolean;
	resultState: AttendanceResultState;
	saved: number;
	total: number;
	latestVersion: number | null;
	legacyVerification: boolean;
}
export type AttendanceQueueFilter = PageParams & {
	q?: string;
	categoryId?: string;
	resultState?: AttendanceResultState;
	initialOverdue?: boolean;
};
export interface AttendanceListReceipt {
	activityId: string;
	sessionId: string;
	operation: AttendanceListOperation | 'delete';
	unchanged: boolean;
	listState: AttendanceListState;
	listRevision: string;
	added: number;
	removed: number;
	finalCount: number | null;
	auditId: string | null;
}

const pending = 'incomplete_attendance';
const completion = `LEFT JOIN LATERAL (
	SELECT CASE WHEN count(*) = 1 THEN min(${reliableCompletion}) END AS completed
	FROM "AuditLog" WHERE entity_id = a.activity_id AND ${completedTransition}
) completion ON true`;
const latestVersion = `LEFT JOIN LATERAL (
	SELECT version, evidence_key FROM "ParticipationListVersion" WHERE activity_id = a.activity_id ORDER BY version DESC LIMIT 1
) latest ON true`;
const priorVerification = `EXISTS (
	SELECT 1 FROM "Registration" r JOIN "Participation" p USING (registration_id)
	WHERE r.activity_id = a.activity_id
)`;
const activitySummary = (scope: string, clock: string, verified: string) => `
	SELECT a.activity_id AS "activityId", a.title, a.category_id::text AS "categoryId", o.name AS "organizationName",
		completion.completed AS "completedAt", completion.completed + ${verificationDeadlineInterval} AS "initialDeadlineAt",
		COALESCE(completion.completed + ${verificationDeadlineInterval} < ${clock}::timestamptz AND latest.version IS NULL, false) AS "initialOverdue",
		CASE WHEN latest.version IS NOT NULL THEN CASE WHEN ${verified} THEN 'verified' ELSE 'pending_reconfirmation' END
			WHEN counts.total = 0 OR counts.saved < counts.total THEN '${pending}' ELSE 'pending_verification' END AS "resultState",
		counts.saved, counts.total, latest.version AS "latestVersion",
		(latest.version IS NULL AND ${priorVerification}) AS "legacyVerification"
	FROM "Activity" a JOIN "Organization" o USING (organization_id)
	${completion}
	${latestVersion}
	CROSS JOIN LATERAL (
		SELECT count(*)::int AS total, count(*) FILTER (WHERE al.is_saved)::int AS saved
		FROM "ActivitySchedule" s LEFT JOIN "AttendanceList" al USING (schedule_id, activity_id)
		WHERE s.activity_id = a.activity_id
	) counts
	WHERE a.status = 'completed' AND ${scope}`;

export function toAttendanceSummary(row: ActivityRow) {
	const { saved, total, legacyVerification: _legacyVerification, ...rest } = row;
	return {
		...rest,
		completedAt: row.completedAt ? new Date(row.completedAt).toISOString() : null,
		initialDeadlineAt: row.initialDeadlineAt ? new Date(row.initialDeadlineAt).toISOString() : null,
		progress: { savedSessions: saved, totalSessions: total },
	};
}

async function matchingOfficialActivities(db: PoolClient, scope: string, values: unknown[]) {
	const { rows } = await db.query<{ activity_id: string; evidence_key: string }>(`
		SELECT a.activity_id, latest.evidence_key FROM "Activity" a ${latestVersion}
		WHERE a.status = 'completed' AND latest.version IS NOT NULL AND ${scope}`, values);
	const verified: string[] = [];
	for (const { activity_id, evidence_key } of rows) {
		const evidence = await savedParticipationEvidence(db, activity_id);
		if (participationEvidenceKey(evidence) === evidence_key && evaluateSavedParticipation(evidence).hasProposal
			&& evidence.completion.length === 1 && evidence.completion[0].completedAt) verified.push(activity_id);
	}
	return verified;
}

export async function completedAttendanceQueue(db: PoolClient, actor: string, organizationIds: string[], office: boolean,
	filter: AttendanceQueueFilter, now: Date) {
	const { page, limit } = filter;
	const scope = `a.organization_id = ANY($2::bigint[])
		AND ($3 OR EXISTS (SELECT 1 FROM "ActivityManage" m WHERE m.activity_id = a.activity_id AND m.user_id = $1))
		AND ($4::text IS NULL OR strpos(lower(a.title), lower($4)) > 0)
		AND ($5::text IS NULL OR a.category_id::text = $5)`;
	const scopeValues = [actor, organizationIds, office, filter.q ?? null, filter.categoryId ?? null];
	const verified = await matchingOfficialActivities(db, scope, scopeValues);
	const result = await db.query<{ items: ActivityRow[]; total: number }>(`
		WITH summaries AS (${activitySummary(scope, '$10', 'a.activity_id = ANY($11::text[])')}), filtered AS (
			SELECT * FROM summaries WHERE ($6::text IS NULL OR "resultState" = $6)
				AND ($7::boolean IS NULL OR "initialOverdue" = $7)
		), listing AS (
			SELECT * FROM filtered ORDER BY "completedAt" ASC NULLS LAST, "activityId" ASC LIMIT $8 OFFSET $9
		)
		SELECT (SELECT count(*)::int FROM filtered) AS total,
			COALESCE(jsonb_agg(to_jsonb(listing) ORDER BY "completedAt" ASC NULLS LAST, "activityId" ASC), '[]') AS items
		FROM listing`, [...scopeValues, filter.resultState ?? null, filter.initialOverdue ?? null, limit, (page - 1) * limit, now, verified]);
	return paged(result.rows[0].items.map(toAttendanceSummary), page, limit, result.rows[0].total);
}

export async function completedActivitySummary(db: PoolClient, activityId: string, now: Date, matchesVersion?: boolean) {
	const verified = matchesVersion ?? ((await matchingOfficialActivities(db, 'a.activity_id = $1', [activityId])).length > 0);
	const result = await db.query<ActivityRow>(activitySummary('a.activity_id = $1', '$2', '$3::boolean'), [activityId, now, verified]);
	return result.rows[0] ?? missing();
}

export async function attendanceSessionCards(db: PoolClient, activityId: string, sessionId?: string) {
	const result = await db.query<{
		sessionId: string; startsAt: Date; endsAt: Date; location: string | null; registeredCount: number | null;
		attendedCount: number | null; listState: AttendanceListState; registrationEvidenceAvailable: boolean;
		revision: string;
	}>(`
		WITH evidence AS (
			SELECT NOT EXISTS (
				SELECT 1 FROM "Registration" r WHERE r.activity_id = $1 AND r.status = 'confirmed'
				AND NOT EXISTS (
					SELECT 1 FROM "RegistrationSession" rs JOIN "ActivitySchedule" s USING (schedule_id, activity_id)
					WHERE rs.activity_id = r.activity_id AND rs.registration_id = r.registration_id
				)
			) AS available
		)
		SELECT s.schedule_id::text AS "sessionId", s.starts_at AS "startsAt", s.ends_at AS "endsAt", s.location,
			CASE WHEN evidence.available THEN roster.total END AS "registeredCount",
			CASE WHEN al.is_saved THEN attendees.total END AS "attendedCount",
			CASE WHEN NOT COALESCE(al.is_saved, false) THEN 'missing'
				WHEN attendees.total = 0 THEN 'saved_empty' ELSE 'saved_nonempty' END AS "listState",
			evidence.available AS "registrationEvidenceAvailable", COALESCE(al.revision, 0)::text AS revision
		FROM "ActivitySchedule" s CROSS JOIN evidence LEFT JOIN "AttendanceList" al USING (schedule_id, activity_id)
		CROSS JOIN LATERAL (
			SELECT count(*)::int AS total FROM "RegistrationSession" rs JOIN "Registration" r USING (registration_id, activity_id)
			WHERE rs.activity_id = s.activity_id AND rs.schedule_id = s.schedule_id AND r.status = 'confirmed'
		) roster
		CROSS JOIN LATERAL (
			SELECT count(*)::int AS total FROM "AttendanceListMember" m WHERE m.schedule_id = s.schedule_id
		) attendees
		WHERE s.activity_id = $1 AND ($2::bigint IS NULL OR s.schedule_id = $2)
		ORDER BY s.starts_at, s.schedule_id`, [activityId, sessionId ?? null]);
	return result.rows;
}

export type SessionCard = Awaited<ReturnType<typeof attendanceSessionCards>>[number];

export async function attendanceSessionRoster(db: PoolClient, activityId: string, sessionId: string) {
	const result = await db.query<AttendanceStudent & { inList: boolean; registrationEligible: boolean }>(`
		WITH linked AS (
			SELECT r.registration_id FROM "RegistrationSession" rs JOIN "Registration" r USING (registration_id, activity_id)
			WHERE rs.activity_id = $1 AND rs.schedule_id = $2 AND r.status = 'confirmed'
		), members AS (
			SELECT registration_id FROM "AttendanceListMember" WHERE activity_id = $1 AND schedule_id = $2
		)
		SELECT r.registration_id::text AS "registrationId", r.user_id AS "studentNumber", u.full_name AS "studentName",
			members.registration_id IS NOT NULL AS "inList", linked.registration_id IS NOT NULL AS "registrationEligible"
		FROM linked FULL JOIN members USING (registration_id)
		JOIN "Registration" r ON r.registration_id = COALESCE(linked.registration_id, members.registration_id)
		JOIN "User" u ON u.user_id = r.user_id ORDER BY r.user_id, r.registration_id`, [activityId, sessionId]);
	return result.rows;
}

export async function attendancePreviouslyVerified(db: PoolClient, activityId: string) {
	const { rows } = await db.query<{ verified: boolean }>(`SELECT (${priorVerification} OR latest.version IS NOT NULL) AS verified
		FROM "Activity" a ${latestVersion} WHERE a.activity_id = $1`, [activityId]);
	return rows[0]?.verified ?? false;
}

interface AttendanceDelta {
	added: AttendanceStudent[];
	removed: AttendanceStudent[];
	finalCount: number | null;
}

export async function writeAttendanceList(db: PoolClient, actor: string, activityId: string, session: SessionCard,
	operation: AttendanceListReceipt['operation'], delta: AttendanceDelta, reason?: string, requestFingerprint?: string) {
	const { added, removed, finalCount } = delta;
	const listState = finalCount === null ? 'missing' : finalCount === 0 ? 'saved_empty' : 'saved_nonempty';
	const unchanged = session.listState === listState && !added.length && !removed.length;
	const receipt: AttendanceListReceipt = { activityId, sessionId: session.sessionId, operation, unchanged,
		listState, listRevision: session.revision, added: added.length, removed: removed.length, finalCount, auditId: null };
	if (unchanged) return receipt;

	const { rows } = await db.query<{ revision: string }>(`INSERT INTO "AttendanceList" (activity_id, schedule_id, is_saved, revision)
		VALUES ($1,$2,$3,1) ON CONFLICT (schedule_id) DO UPDATE
		SET is_saved = EXCLUDED.is_saved, revision = "AttendanceList".revision + 1 RETURNING revision::text`,
		[activityId, session.sessionId, finalCount !== null]);
	const addedRegistrationIds = added.map(student => student.registrationId);
	const removedRegistrationIds = removed.map(student => student.registrationId);
	if (removed.length) {
		await db.query('DELETE FROM "AttendanceListMember" WHERE schedule_id = $1 AND registration_id = ANY($2::bigint[])',
			[session.sessionId, removedRegistrationIds]);
	}
	if (added.length) {
		await db.query(`INSERT INTO "AttendanceListMember" (activity_id, schedule_id, registration_id, student_id)
			SELECT $1, $2, registration_id, student_id FROM unnest($3::bigint[], $4::text[]) AS rows(registration_id, student_id)`,
			[activityId, session.sessionId, addedRegistrationIds, added.map(student => student.studentNumber)]);
	}
	receipt.listRevision = rows[0].revision;
	receipt.auditId = await writeAudit(db, {
		actorUserId: actor, entityType: 'AttendanceList', entityId: activityId, action: 'attendance.list.change', reason,
		before: { listState: session.listState, revision: session.revision },
		after: { sessionId: session.sessionId, operation, listState, revision: receipt.listRevision,
			addedRegistrationIds, removedRegistrationIds, ...(requestFingerprint ? { requestFingerprint } : {}) },
	}, true);
	return receipt;
}

export async function replayAttendanceDelete(db: PoolClient, activityId: string, sessionId: string, actor: string, requestFingerprint: string) {
	const { rows } = await db.query<{ auditId: string; revision: string; removed: number }>(`
		SELECT audit_id::text AS "auditId", after_values->>'revision' AS revision,
			jsonb_array_length(after_values->'removedRegistrationIds') AS removed
		FROM "AuditLog" WHERE entity_type = 'AttendanceList' AND action = 'attendance.list.change'
			AND entity_id = $1 AND actor_user_id = $2 AND after_values->>'sessionId' = $3
			AND after_values->>'requestFingerprint' = $4 AND after_values->>'operation' = 'delete'
		ORDER BY audit_id DESC LIMIT 1`, [activityId, actor, sessionId, requestFingerprint]);
	const row = rows[0];
	return row && { activityId, sessionId, operation: 'delete', unchanged: false, listState: 'missing',
		listRevision: row.revision, added: 0, removed: row.removed, finalCount: null, auditId: row.auditId } satisfies AttendanceListReceipt;
}

export async function attendanceListHistory(db: PoolClient, activityId: string, { page, limit }: PageParams) {
	const { rows } = await db.query<{ total: number; items: unknown[] }>(`
		WITH activity_audit AS (
			SELECT a.*, COALESCE(v.confirmed_at, a.occurred_at) AS event_at
			FROM "AuditLog" a LEFT JOIN "ParticipationListVersion" v ON v.audit_id = a.audit_id AND v.activity_id = a.entity_id
			WHERE a.entity_id = $1 AND ((a.entity_type = 'AttendanceList' AND a.action = 'attendance.list.change')
				OR (v.audit_id IS NOT NULL AND a.entity_type = 'ParticipationListVersion'
					AND a.action = 'participation.list.confirm' AND a.after_values ? 'awardedCredits'))
		), events AS (
			SELECT audit_id, event_at, jsonb_build_object('auditId', audit_id::text, 'actorUserId', actor_user_id,
				'occurredAt', to_char(event_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
				'reason', NULLIF(reason, action), 'change', CASE WHEN action = 'participation.list.confirm' THEN
					jsonb_build_object('version', after_values->'version', 'previousVersion', after_values->'previousVersion',
						'awardedCredits', after_values->'awardedCredits', 'reactivatedCredits', after_values->'reactivatedCredits',
						'excludedDependentCredits', after_values->'excludedDependentCredits', 'retainedIndependentCredits', after_values->'retainedIndependentCredits')
				ELSE jsonb_build_object(
					'operation', after_values->'operation', 'sessionId', after_values->'sessionId',
					'beforeState', before_values->'listState', 'afterState', after_values->'listState',
					'beforeRevision', before_values->'revision', 'afterRevision', after_values->'revision',
					'addedRegistrationIds', after_values->'addedRegistrationIds', 'removedRegistrationIds', after_values->'removedRegistrationIds'
				) END) AS event
			FROM activity_audit
		), listing AS (SELECT * FROM events ORDER BY event_at DESC, audit_id DESC LIMIT $2 OFFSET $3)
		SELECT (SELECT count(*)::int FROM events) AS total,
			COALESCE(jsonb_agg(event ORDER BY event_at DESC, audit_id DESC), '[]') AS items FROM listing`,
		[activityId, limit, (page - 1) * limit]);
	return paged(rows[0].items, page, limit, rows[0].total);
}
