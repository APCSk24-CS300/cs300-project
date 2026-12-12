import type { PoolClient } from 'pg';
import type { PublishedActivityPolicy } from '../services/Function7Policy.ts';

type AwardScope = { activityId: string; studentId: string };
type AwardOrigin = { origin: 'participation'; appealId?: never } | { origin: 'internal_appeal'; appealId: string };

interface ClaimEvidence {
	studentId: string;
	state: 'claimed' | 'quarantined';
	scoreId: string | null;
	origin: AwardOrigin['origin'] | null;
	appealId: string | null;
	approvalRef: string | null;
	fixedPoints: string | null;
	policyVersionId: string | null;
	criterionId: string | null;
	semesterId: string | null;
}

const claimColumns = `student_id AS "studentId", state, score_id::text AS "scoreId", origin,
	appeal_id::text AS "appealId", approval_ref AS "approvalRef", fixed_points::text AS "fixedPoints",
	policy_version_id::text AS "policyVersionId", criterion_id::text AS "criterionId", semester_id::text AS "semesterId"`;

/** Preserve reads during the migration rollout. An absent table cannot authorize any awards. */
export async function readActivityAwardEvidence(db: PoolClient, activityId: string) {
	const { rows: [storage] } = await db.query<{ available: boolean }>(`SELECT
		to_regclass('"ActivityScoreAwardClaim"') IS NOT NULL AS available`);
	if (!storage.available) return null;
	const { rows } = await db.query<ClaimEvidence>(`SELECT ${claimColumns} FROM "ActivityScoreAwardClaim"
		WHERE activity_id = $1 ORDER BY student_id COLLATE "C"`, [activityId]);
	const { rows: conflicts } = await db.query<{ studentId: string; scoreIds: string[] }>(`SELECT student_id AS "studentId",
		array_agg(score_id::text ORDER BY score_id) AS "scoreIds" FROM "ActivityAwardCandidate"
		WHERE activity_id = $1 GROUP BY student_id HAVING count(*) > 1 OR bool_or(source = 'recognition')
		ORDER BY student_id COLLATE "C"`, [activityId]);
	return rows.length || conflicts.length ? { claims: rows, conflicts } : null;
}

export type ActivityAward =
	| { kind: 'unclaimed' }
	| { kind: 'unattributed' | 'quarantined'; scoreIds: string[] }
	| { kind: 'claimed'; scoreId: string; registrationId: string; origin: AwardOrigin['origin']; invalidated: boolean; hasScoreChanges: boolean };

/** Shared writers must take this lock before checking existing scores or creating one. */
export async function lockActivityAward(db: PoolClient, scope: AwardScope, policy?: PublishedActivityPolicy): Promise<ActivityAward> {
	const { rowCount } = await db.query('SELECT 1 FROM "Activity" WHERE activity_id = $1 FOR UPDATE', [scope.activityId]);
	if (!rowCount) throw new Error('Activity award requires an existing activity');
	// After waiting for the lock, READ COMMITTED gives this statement the winning writer's committed evidence.
	const { rows: [settings] } = await db.query<{ isolation: string; active: boolean }>(`SELECT
		current_setting('transaction_isolation') AS isolation, pg_current_xact_id_if_assigned() IS NOT NULL AS active`);
	if (!settings.active || settings.isolation !== 'read committed') {
		throw new Error('Activity award claims require an active READ COMMITTED transaction');
	}
	return inspectActivityAward(db, scope, policy);
}

interface AwardCandidate {
	studentId: string; scoreId: string; registrationId: string; source: 'participation' | 'recognition';
	invalidated: boolean; hasScoreChanges: boolean; compatiblePolicy: boolean; approvalMatches: boolean; unadjustedAmountMatches: boolean;
}

/** Uses the caller's consistent snapshot or the already-locked activity. */
export async function inspectActivityAwards(db: PoolClient, activityId: string, studentIds: readonly string[], policy?: PublishedActivityPolicy) {
	const result = new Map<string, ActivityAward>();
	if (!studentIds.length) return result;
	const { rows: claims } = await db.query<ClaimEvidence>(`SELECT ${claimColumns} FROM "ActivityScoreAwardClaim"
		WHERE activity_id = $1 AND student_id = ANY($2::text[])`, [activityId, studentIds]);
	const { rows: candidates } = await db.query<AwardCandidate>(`SELECT c.student_id AS "studentId", c.score_id::text AS "scoreId",
			p.registration_id::text AS "registrationId", c.source, p.invalidated_at IS NOT NULL AS invalidated,
			EXISTS (SELECT FROM "ScoreChange" sc WHERE sc.score_id = c.score_id) AS "hasScoreChanges",
			(a.scoring_semester_id = t.semester_id AND t.base_points = claim.fixed_points AND t.weighted_points = claim.fixed_points
				AND (t.policy_version_id, t.criterion_id, t.semester_id) = (claim.policy_version_id, claim.criterion_id, claim.semester_id)) AS "compatiblePolicy",
			(t.points_awarded = claim.fixed_points) AS "unadjustedAmountMatches",
			(claim.appeal_id IS NULL OR EXISTS (SELECT FROM "Appeal" ap WHERE ap.appeal_id = claim.appeal_id AND ap.status = 'approved'
				AND ap.activity_id = c.activity_id AND ap.submitted_by_user_id = c.student_id
				AND ap.type = 'score_correction' AND ap.issue_type = 'missing_score')) AS "approvalMatches"
		FROM "ActivityAwardCandidate" c JOIN "Activity" a USING (activity_id) JOIN "TrainingScore" t USING (score_id)
		LEFT JOIN "Participation" p USING (participation_id)
		LEFT JOIN "ActivityScoreAwardClaim" claim ON claim.activity_id = c.activity_id AND claim.student_id = c.student_id
		WHERE c.activity_id = $1 AND c.student_id = ANY($2::text[]) ORDER BY c.score_id`, [activityId, studentIds]);
	const claimsByStudent = new Map(claims.map(claim => [claim.studentId, claim]));
	const candidatesByStudent = new Map<string, AwardCandidate[]>();
	for (const candidate of candidates) {
		const group = candidatesByStudent.get(candidate.studentId) ?? [];
		group.push(candidate);
		candidatesByStudent.set(candidate.studentId, group);
	}
	for (const studentId of studentIds) {
		result.set(studentId, classifyAward(activityId, claimsByStudent.get(studentId), candidatesByStudent.get(studentId) ?? [], policy));
	}
	return result;
}

function classifyAward(activityId: string, claim: ClaimEvidence | undefined, candidates: AwardCandidate[], policy?: PublishedActivityPolicy): ActivityAward {
	const scoreIds = candidates.map(row => row.scoreId);
	const candidate = candidates[0];
	if (claim?.state === 'quarantined' || candidates.length > 1 || candidate?.source === 'recognition') {
		return { kind: 'quarantined', scoreIds };
	}
	if (claim) {
		const changedPolicy = policy && (policy.activityId !== activityId || policy.policyVersionId !== claim.policyVersionId ||
			policy.criterionId !== claim.criterionId || policy.semesterId !== claim.semesterId || policy.approvalRef !== claim.approvalRef ||
			Number(policy.fixedPoints) !== Number(claim.fixedPoints));
		if (!candidate || claim.scoreId !== candidate.scoreId || !claim.origin ||
			!candidate.compatiblePolicy || !candidate.approvalMatches || changedPolicy ||
			(!candidate.hasScoreChanges && !candidate.unadjustedAmountMatches)) return { kind: 'quarantined', scoreIds };
		return { kind: 'claimed', scoreId: claim.scoreId, registrationId: candidate.registrationId, origin: claim.origin,
			invalidated: candidate.invalidated, hasScoreChanges: candidate.hasScoreChanges };
	}
	return candidate ? { kind: 'unattributed', scoreIds } : { kind: 'unclaimed' };
}

/** Inspect one key using the same classification as the complete participation proposal. */
export async function inspectActivityAward(db: PoolClient, scope: AwardScope, policy?: PublishedActivityPolicy): Promise<ActivityAward> {
	return (await inspectActivityAwards(db, scope.activityId, [scope.studentId], policy)).get(scope.studentId)!;
}

/** Both writers must use this entry point in their transaction before creating a score. */
export async function claimActivityAward(db: PoolClient, scope: AwardScope, policy: PublishedActivityPolicy,
	provenance: AwardOrigin, createScore: (db: PoolClient) => Promise<string>): Promise<ActivityAward> {
	if (policy.activityId !== scope.activityId) throw new Error('Activity award policy belongs to another activity');
	const existing = await lockActivityAward(db, scope, policy);
	if (existing.kind !== 'unclaimed') return existing;
	const scoreId = await createScore(db);
	const { rows: [recorded] } = await db.query<{ registrationId: string }>(`WITH claimed AS (INSERT INTO "ActivityScoreAwardClaim"
		(student_id, activity_id, state, score_id, origin, appeal_id, approval_ref, fixed_points, policy_version_id, criterion_id, semester_id)
		SELECT $1, $2, 'claimed', t.score_id, $4, $5, $6, $7, t.policy_version_id, t.criterion_id, t.semester_id FROM "TrainingScore" t
		WHERE t.score_id = $3 AND t.policy_version_id = $8 AND t.criterion_id = $9 AND t.semester_id = $10
		RETURNING score_id) SELECT p.registration_id::text AS "registrationId"
		FROM claimed JOIN "TrainingScore" t USING (score_id) JOIN "Participation" p USING (participation_id)`,
	[scope.studentId, scope.activityId, scoreId, provenance.origin, provenance.appealId ?? null,
		policy.approvalRef, policy.fixedPoints, policy.policyVersionId, policy.criterionId, policy.semesterId]);
	if (!recorded) throw new Error('Activity award score does not match the resolved policy');
	return { kind: 'claimed', scoreId, registrationId: recorded.registrationId, origin: provenance.origin, invalidated: false, hasScoreChanges: false };
}
