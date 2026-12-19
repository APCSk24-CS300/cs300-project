import type { PoolClient } from 'pg';
import { validateTrainingPolicyEntry } from '../services/TrainingPolicyEvaluator.ts';
import type { PolicyInterpretation } from '../services/TrainingPolicyInterpretation.ts';
import { vietnamSemesterStart } from './SemesterRepository.ts';

// Both the configured time and the actual administrative activation must predate the award term.
export const legacyVersionEffectiveAtSemesterStart = `isfinite(v.activation_at) AND isfinite(v.activated_at)
	AND greatest(v.activation_at, v.activated_at) <= (${vietnamSemesterStart})`;

export function fixedActivityBaseRule(policy: PolicyInterpretation, ruleKey: string) {
	const entry = validateTrainingPolicyEntry(policy, { kind: 'rule', ruleKey });
	const rule = entry.kind === 'accepted' ? entry.rule : undefined;
	return rule?.scope === 'occurrence' && rule.points !== null && rule.points >= 0 &&
		(!rule.config || rule.config.baseAward === true) &&
		!rule.requiresSessions && !rule.requires && !rule.override ? rule : null;
}

/** Validate the exact owner-selected legacy tuple on the caller's decision transaction. */
export async function hasCompatibleLegacyAward(db: PoolClient, tuple: {
	policyVersionId: string; criterionId: string; semesterId: string; points: number;
}) {
	const { rowCount } = await db.query(`SELECT FROM "ScoringPolicyVersion" v JOIN "Semester" s USING (semester_id)
		WHERE (v.policy_version_id,v.criterion_id,v.semester_id)=($1,$2,$3)
			AND v.weight=1 AND $4::numeric BETWEEN v.min_points AND v.max_points
			AND ${legacyVersionEffectiveAtSemesterStart}
		FOR SHARE OF v,s`, [tuple.policyVersionId, tuple.criterionId, tuple.semesterId, tuple.points]);
	return rowCount === 1;
}

export async function readRecognitionScoreTuple(db: PoolClient, semesterId: string, points: number) {
	const { rows:[tuple] } = await db.query<{ policyVersionId:string; criterionId:string }>(`
		SELECT v.policy_version_id::text AS "policyVersionId",v.criterion_id::text AS "criterionId"
		FROM "ScoringPolicyVersion" v JOIN "Semester" s USING (semester_id)
		WHERE v.semester_id=$1 AND v.weight=1 AND $2::numeric BETWEEN v.min_points AND v.max_points
			AND ${legacyVersionEffectiveAtSemesterStart}
		ORDER BY v.criterion_id,v.version DESC,v.policy_version_id LIMIT 1 FOR SHARE OF v,s
	`,[semesterId,points]);
	return tuple;
}
