import type { PoolClient } from 'pg';
import type { PolicyEntry } from '../services/TrainingPolicyEvaluator.ts';
import type { PolicyProof, PolicyProofInput } from '../services/TrainingEvidenceProof.ts';

export type EvidenceScope =
	| { kind: 'faculty'; semesterId: string; facultyId: string }
	| { kind: 'activity'; semesterId: string; activityId: string };

export interface EvidenceIdentity {
	studentId: string;
	group: string;
	/** Stable issuer reference, retained across retries. Omit for single logical assessments. */
	occurrenceRef?: string;
}

interface EvidenceReviewRowBase extends EvidenceIdentity {
	rowId: string;
	inputRows: readonly number[];
	expectedRevision: number;
	policyProofInput?: PolicyProofInput;
}

export type EvidenceReviewRow = EvidenceReviewRowBase & (
	| { operation: 'confirm'; entry: PolicyEntry; reason?: string }
	| { operation: 'correct'; entry: PolicyEntry; reason: string }
	| { operation: 'revoke'; reason: string }
);

export interface ReviewedEvidenceRow {
	row: EvidenceReviewRow;
	ruleKey: string | null;
	points: number | null;
	status: CurrentTrainingEvidence['status'];
	policyProof?: PolicyProof;
	entry?: PolicyEntry;
	comparison?: { fingerprint: string; reason: string | null };
}

export interface CurrentTrainingEvidence extends Omit<EvidenceIdentity, 'occurrenceRef'> {
	occurrenceRef: string | null;
	recordId: string;
	semesterId: string;
	activityId: string | null;
	policyKey: string;
	interpretationRevision: string;
	revision: number;
	status: 'confirmed' | 'unknown' | 'revoked';
	entry: PolicyEntry | null;
	previousProof?: PolicyProof | null;
	ruleKey: string | null;
	points: number | null;
	evidenceId: string | null;
}

export interface EvidenceReceipt {
	reviewId: string;
	rows: { rowId: string; recordId: string; revision: number; changed: boolean; record: CurrentTrainingEvidence }[];
}

export interface StoredEvidenceReview {
	reviewId: string;
	scope: EvidenceScope;
	revision: number;
	expired: boolean;
	expiresAt: string;
	cancelled: boolean;
	prepared: unknown;
	policyKey: string;
	interpretationRevision: string;
	fence: string;
	rows: ReviewedEvidenceRow[];
	fingerprint: string | null;
	receipt: EvidenceReceipt | null;
}

const currentFields = `
	s.record_id AS "recordId", s.student_user_id AS "studentId", s.semester_id::text AS "semesterId",
	s.activity_id AS "activityId", s.group_key AS "group", s.occurrence_ref AS "occurrenceRef",
	s.policy_key AS "policyKey", s.interpretation_revision AS "interpretationRevision",
	s.current_revision AS revision, e.effect_status AS status, e.entry, e.rule_key AS "ruleKey",
	e.points, e.evidence_id::text AS "evidenceId"`;

type Queryable = Pick<PoolClient, 'query'>;

/** Student ID comes from the authorized subject or staff scope. The caller owns the read snapshot. */
export async function readEffectiveTrainingEvidence(db: Queryable, studentId: string, semesterId: string, includeProofOnly = false) {
	const { rows } = await db.query<CurrentTrainingEvidence & { recordedOn: string }>(`
		SELECT ${currentFields}, to_char(e.recorded_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS "recordedOn"
		FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e
		  ON (s.record_id, s.current_revision) = (e.record_id, e.revision)
		WHERE s.student_user_id = $1 AND s.semester_id = $2 AND e.effect_status <> 'revoked'
		  AND ($3::boolean OR e.entry->>'kind' IS DISTINCT FROM 'fact_attestation')
		ORDER BY s.record_id
	`, [studentId, semesterId, includeProofOnly]);
	return rows;
}

/** Current state, including revoked, for review preparation and confirmation. */
export async function readTrainingEvidenceIdentity(db: Queryable, scope: EvidenceScope, identity: EvidenceIdentity, lock = false) {
	const where = `
		WHERE s.student_user_id = $1 AND s.group_key = $2 AND s.occurrence_ref IS NOT DISTINCT FROM $3::text
		  AND (($4::text IS NULL AND s.activity_id IS NULL AND s.semester_id = $5)
		    OR ($4::text IS NOT NULL AND s.activity_id = $4))
	`;
	const parameters = [identity.studentId, identity.group, identity.occurrenceRef ?? null,
		scope.kind === 'activity' ? scope.activityId : null, scope.semesterId];
	if (lock) {
		// Read the event in a new statement after any wait for a concurrent pointer update.
		const locked = await db.query(`SELECT s.record_id FROM "TrainingEvidenceState" s ${where} FOR UPDATE OF s`, parameters);
		if (!locked.rowCount) return undefined;
	}
	const { rows } = await db.query<CurrentTrainingEvidence>(`
		SELECT ${currentFields}
		FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e
		  ON (s.record_id, s.current_revision) = (e.record_id, e.revision)
		${where}
	`, parameters);
	return rows[0];
}

export async function lockTrainingEvidenceReview(db: Queryable, actor: string, reviewId: string) {
	const { rows } = await db.query<StoredEvidenceReview>(`
		SELECT review_id AS "reviewId", revision, expires_at <= clock_timestamp() AS expired,
			expires_at AS "expiresAt", coalesce((reviewed_rows->0->>'cancelled')::boolean,false) AS cancelled,
			reviewed_rows->0->'prepared' AS prepared,
			policy_key AS "policyKey", interpretation_revision AS "interpretationRevision",
			CASE WHEN activity_id IS NULL THEN jsonb_build_object('kind','faculty','facultyId',faculty_id,
				'semesterId',semester_id::text) ELSE jsonb_build_object('kind','activity','activityId',activity_id,
				'semesterId',semester_id::text) END AS scope,
		authorization_fence AS fence, CASE WHEN reviewed_rows->0 ? 'prepared' AND NOT (reviewed_rows->0 ? 'rows')
			THEN reviewed_rows - 0 ELSE coalesce(reviewed_rows->0->'rows',reviewed_rows) END AS rows,
			request_fingerprint AS fingerprint, receipt
		FROM "TrainingEvidenceReview" WHERE review_id = $1 AND actor_user_id = $2 FOR UPDATE
	`, [reviewId, actor]);
	return rows[0];
}

/** Current non-activity records, including revoked, for a previously authorized set of students. */
export async function readTrainingEvidenceForStudents(db: Queryable, semesterId: string, studentIds: readonly string[]) {
	if (!studentIds.length) return [];
	const { rows } = await db.query<CurrentTrainingEvidence>(`
		SELECT ${currentFields}
		FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e
		  ON (s.record_id, s.current_revision) = (e.record_id, e.revision)
		WHERE s.student_user_id = ANY($1::text[]) AND s.semester_id = $2 AND s.activity_id IS NULL
		ORDER BY s.record_id
	`, [studentIds, semesterId]);
	return rows;
}

export async function readActivityTrainingEvidence(db: Queryable, activityId: string, semesterId: string, studentId?: string, verifiedOnly = false, includeBaseProof = false) {
	const { rows } = await db.query<CurrentTrainingEvidence>(`
		SELECT ${currentFields}${includeBaseProof ? `, CASE WHEN e.effect_status='revoked' THEN (
			SELECT earlier.entry->'policyProof' FROM "TrainingEvidenceEvent" earlier
			WHERE earlier.record_id=s.record_id AND earlier.revision<e.revision AND earlier.entry ? 'policyProof'
			ORDER BY earlier.revision DESC LIMIT 1) END AS "previousProof"` : ''}
		FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e
		  ON (s.record_id, s.current_revision) = (e.record_id, e.revision)
		WHERE s.activity_id=$1 AND s.semester_id=$2 AND ($3::text IS NULL OR s.student_user_id=$3)
			AND (${includeBaseProof ? 'true' : `e.entry->>'kind' IS DISTINCT FROM 'fact_attestation' OR
				e.entry->'policyProof'->>'lane'='reviewed_activity'`})
			${verifiedOnly ? `AND e.effect_status='confirmed' AND nullif(btrim(e.reason),'') IS NOT NULL AND EXISTS (
				SELECT FROM "TrainingPolicyEvidence" proof WHERE proof.evidence_id=e.evidence_id
					AND (proof.activity_id,proof.semester_id,proof.student_user_id,proof.policy_key,proof.rule_key) =
						(s.activity_id,s.semester_id,s.student_user_id,s.policy_key,e.rule_key)
					AND proof.status='verified' AND proof.verified_by_user_id=e.actor_user_id AND proof.reviewed_points=e.points
					AND proof.occurrence_key='function7:'||s.record_id::text||':'||e.revision::text
					AND proof.evidence_ref LIKE 'function7-review:'||e.review_id::text||':rows:%'
			)` : ''}
		ORDER BY s.student_user_id,s.record_id
	`, [activityId,semesterId,studentId ?? null]);
	return rows;
}
