import type { PoolClient } from 'pg';
import { readActivityPolicy, type PublishedActivityPolicy } from '../services/Function7Policy.ts';
import { fixedActivityBaseRule } from './LegacyScoringConfiguration.ts';
import { readDeclarativeScoreProjection } from './DeclarativeScoreProjection.ts';
import type { PolicyInterpretation, Rule } from '../services/TrainingPolicyInterpretation.ts';
import { readDeclarativeWorkflowPolicy, readHistoricalTrainingPolicy } from './TrainingPolicyRepository.ts';
import { verifiedDesignatedActivitySemester } from './SemesterRepository.ts';

export type ActivityScoringMode = 'required_numeric_base' | 'participation_only' | 'outcome_deferred';
export const courseFeedbackBaseRule = '2.2.course-feedback';
type ResolvedDeclarativePolicy = Extract<Awaited<ReturnType<typeof readDeclarativeWorkflowPolicy>>, { kind: 'resolved' }>;

export function declarativeActivityBaseRule(bound: Pick<ResolvedDeclarativePolicy, 'compiled'>, ruleKey: string) {
	const capability = bound.compiled.interpretation.rules[ruleKey];
	if (!capability) return null;
	const { points } = capability.rule.metadata;
	return Number.isSafeInteger(points) && points > 0 &&
		((capability.baseProjection === 'native_occurrence' && capability.rule.metadata.scoring.calculation === 'fixed_integer') ||
		(ruleKey === courseFeedbackBaseRule && capability.baseProjection === 'semester_assessment' && points === 5))
		? capability.rule : null;
}

type Binding = {
	activityId: string;
	semesterId: string;
	policyKey: string;
	interpretationRevision: string;
	mode: ActivityScoringMode;
	baseRuleKey: string | null;
	criterionId: string | null;
	policyVersionId: string | null;
	approvedBy: string;
	approvalRef: string;
	publicationRef: string;
	approvedAt: string;
	publishedAt: string;
};

export type ActivityBaseConfiguration =
	| { binding: Binding; semesterId: string; mode: 'required_numeric_base'; legacy: PublishedActivityPolicy; rule: Rule; interpretation: PolicyInterpretation }
	| { binding: Binding; semesterId: string; mode: 'participation_only' | 'outcome_deferred'; legacy?: never };

export type DeclarativeActivityConfiguration = {
	mode: 'declarative_activity'; semesterId: string; binding: Binding;
	bound: ResolvedDeclarativePolicy;
	legacy: PublishedActivityPolicy | null;
};

type Activity = { activityId: string; scoringSemesterId: string | null };

export async function hasActivityPolicyAccess(db: Pick<PoolClient, 'query'>, names: readonly string[]) {
	const { rows: [result] } = await db.query<{ allowed: boolean }>(`
		SELECT bool_and(coalesce(has_table_privilege(to_regclass(format('%I',name)), 'SELECT'),false)) AS allowed
		FROM unnest($1::text[]) AS name
	`, [names]);
	return result.allowed;
}

export async function readActivityBinding(db: PoolClient, activity: Activity) {
	const semesterId = activity.scoringSemesterId;
	if (!semesterId || !await hasActivityPolicyAccess(db, [
		'ActivityTrainingPolicy', 'SemesterTrainingPolicy',
		'TrainingPolicy', 'TrainingPolicySection', 'TrainingPolicyRule',
	])) return null;
	const { rows: [binding] } = await db.query<Binding>(`
		SELECT activity_id AS "activityId",semester_id::text AS "semesterId",policy_key AS "policyKey",
			interpretation_revision AS "interpretationRevision",mode,base_rule_key AS "baseRuleKey",
			criterion_id::text AS "criterionId",policy_version_id::text AS "policyVersionId",
			approved_by_user_id AS "approvedBy",approval_ref AS "approvalRef",publication_ref AS "publicationRef",
			approved_at::text AS "approvedAt",published_at::text AS "publishedAt"
		FROM "ActivityTrainingPolicy"
		WHERE activity_id=$1 AND semester_id=$2 AND published_at <= statement_timestamp()
	`, [activity.activityId, semesterId]);
	return binding ?? null;
}

/** Use only in a controlled confirmation service with owner-approved persistence and write access. */
export async function readApprovedActivityBaseConfiguration(db: PoolClient, activity: Activity, lock = false) {
	const binding = await readActivityBinding(db, activity);
	if (!binding) return null;
	const { semesterId } = binding;
	if (await readDeclarativeWorkflowPolicy(db, semesterId)) return null;
	const historical = await readHistoricalTrainingPolicy(db, semesterId);
	if (historical.kind !== 'resolved' || binding.policyKey !== historical.binding.policyKey ||
		binding.interpretationRevision !== historical.binding.interpretationRevision) return null;
	if (binding.mode !== 'required_numeric_base') return { binding, semesterId, mode:binding.mode } satisfies ActivityBaseConfiguration;
	if (historical.policy.config && !await verifiedDesignatedActivitySemester(db,semesterId,activity.activityId)) return null;

	if (!binding.baseRuleKey || !binding.criterionId || !binding.policyVersionId ||
		!await hasActivityPolicyAccess(db, ['ActivityScore', 'ScoringPolicyVersion', 'TrainingEvidenceState', 'TrainingEvidenceEvent'])) return null;
	const rule = fixedActivityBaseRule(historical.policy, binding.baseRuleKey);
	if (!rule) return null;
	const legacy = await readBoundActivityTuple(db, activity, binding, rule.points, lock);
	if (!legacy) return null;
	return { binding, semesterId, mode:binding.mode, legacy, rule, interpretation:historical.policy } satisfies ActivityBaseConfiguration;
}

async function readBoundActivityTuple(db: PoolClient, activity: Activity, binding: Binding, points: number | null, lock: boolean,
	exactProjection?: true) {
	const { rows: [settings] } = await db.query<{ fixedPoints: string; criterionMax: string }>(`
		SELECT a.base_points::text AS "fixedPoints", v.max_points::text AS "criterionMax"
		FROM "ActivityScore" a JOIN "ScoringPolicyVersion" v USING (policy_version_id)
		WHERE a.activity_id=$1 AND v.policy_version_id=$2 AND a.base_points=$3::numeric
			AND a.base_points BETWEEN v.min_points AND v.max_points AND v.weight=1
		${lock ? 'FOR SHARE OF a' : ''}
	`, [binding.activityId, binding.policyVersionId, points]);
	if (!settings) return null;
	const legacy = { ...settings, activityId:binding.activityId, semesterId:binding.semesterId, approvalRef:binding.approvalRef,
		criterionId:binding.criterionId!, policyVersionId:binding.policyVersionId! };
	if (exactProjection) return legacy;
	const { resolution } = await readActivityPolicy(db, activity, async () => [legacy], lock);
	return resolution.kind === 'resolved' ? resolution.policy : null;
}

/** Declarative consumers verify the Activity binding against the protected semester projection. */
export async function readDeclarativeActivityConfiguration(db: PoolClient, activity: Activity, lock = false) {
	if (!activity.scoringSemesterId) return null;
	const binding = await readActivityBinding(db, activity);
	if (!binding) return null;
	const bound = await readDeclarativeWorkflowPolicy(db, binding.semesterId);
	if (bound?.kind !== 'resolved' || binding.policyKey !== bound.binding.policyKey ||
		binding.interpretationRevision !== bound.binding.interpretationRevision) return null;
	const rule = declarativeActivityBaseRule(bound, binding.baseRuleKey ?? '');
	const projection = binding.mode === 'required_numeric_base' && rule &&
		await verifiedDesignatedActivitySemester(db, binding.semesterId, binding.activityId)
		? await readDeclarativeScoreProjection(db, bound, rule.ruleKey, 'base_activity', rule.metadata.points, lock) : null;
	const legacy = projection && rule && binding.criterionId === projection.criterionId &&
		binding.policyVersionId === projection.policyVersionId && binding.approvalRef === projection.approvalRef
		? await readBoundActivityTuple(db, activity, binding, rule.metadata.points, lock, true) : null;
	return { mode:'declarative_activity', semesterId:binding.semesterId, binding, bound, legacy } satisfies DeclarativeActivityConfiguration;
}

type NumericBaseConfiguration = { binding: Binding };

export async function recordActivityBaseRuleLink(db: PoolClient, scoreId: string, { binding }: NumericBaseConfiguration) {
	await db.query(`INSERT INTO "TrainingScoreRuleLink" (score_id,activity_id,semester_id,policy_key,interpretation_revision,rule_key)
		VALUES ($1,$2,$3,$4,$5,$6)`, [scoreId,binding.activityId,binding.semesterId,binding.policyKey,binding.interpretationRevision,binding.baseRuleKey]);
}

export async function hasActivityBaseRuleLink(db: PoolClient, scoreId: string, { binding }: NumericBaseConfiguration) {
	const { rowCount } = await db.query(`SELECT FROM "TrainingScoreRuleLink"
		WHERE score_id=$1 AND activity_id=$2 AND semester_id=$3 AND policy_key=$4 AND interpretation_revision=$5 AND rule_key=$6`,
	[scoreId,binding.activityId,binding.semesterId,binding.policyKey,binding.interpretationRevision,binding.baseRuleKey]);
	return rowCount === 1;
}
