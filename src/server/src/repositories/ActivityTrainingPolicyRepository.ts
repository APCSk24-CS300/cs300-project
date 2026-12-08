import type { PoolClient } from 'pg';
import { readActivityPolicy, type PublishedActivityPolicy } from '../services/Function7Policy.ts';
import { validateTrainingPolicyEntry } from '../services/TrainingPolicyEvaluator.ts';
import type { PolicyInterpretation, Rule } from '../services/TrainingPolicyInterpretation.ts';
import { readHistoricalTrainingPolicy } from './TrainingPolicyRepository.ts';

export type ActivityScoringMode = 'required_numeric_base' | 'participation_only' | 'outcome_deferred';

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

type Activity = { activityId: string; scoringSemesterId: string | null };

export async function hasActivityPolicyAccess(db: Pick<PoolClient, 'query'>, names: readonly string[]) {
	const { rows: [result] } = await db.query<{ allowed: boolean }>(`
		SELECT bool_and(coalesce(has_table_privilege(to_regclass(format('%I',name)), 'SELECT'),false)) AS allowed
		FROM unnest($1::text[]) AS name
	`, [names]);
	return result.allowed;
}

/** Use only in a controlled confirmation service with owner-approved persistence and write access. */
export async function readApprovedActivityBaseConfiguration(db: PoolClient, activity: Activity, lock = false) {
	const semesterId = activity.scoringSemesterId;
	if (!semesterId || !await hasActivityPolicyAccess(db, [
		'ActivityTrainingPolicy', 'TrainingScoreRuleLink', 'SemesterTrainingPolicy',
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
	if (!binding) return null;
	const historical = await readHistoricalTrainingPolicy(db, semesterId);
	if (historical.kind !== 'resolved' || binding.policyKey !== historical.binding.policyKey ||
		binding.interpretationRevision !== historical.binding.interpretationRevision) return null;
	if (binding.mode !== 'required_numeric_base') return { binding, semesterId, mode:binding.mode } satisfies ActivityBaseConfiguration;

	if (!binding.baseRuleKey || !binding.criterionId || !binding.policyVersionId ||
		!await hasActivityPolicyAccess(db, ['ActivityScore', 'ScoringPolicyVersion', 'TrainingEvidenceState', 'TrainingEvidenceEvent'])) return null;
	const entry = validateTrainingPolicyEntry(historical.policy, { kind:'rule', ruleKey:binding.baseRuleKey });
	if (entry.kind !== 'accepted' || !entry.rule || entry.rule.scope !== 'occurrence' || entry.rule.points === null ||
		entry.rule.points < 0 || entry.rule.requiresSessions || entry.rule.requires || entry.rule.override) return null;
	const { rows: [settings] } = await db.query<{ fixedPoints: string; criterionMax: string }>(`
		SELECT a.base_points::text AS "fixedPoints", v.max_points::text AS "criterionMax"
		FROM "ActivityScore" a JOIN "ScoringPolicyVersion" v USING (policy_version_id)
		WHERE a.activity_id=$1 AND v.policy_version_id=$2 AND a.base_points=$3::numeric
			AND a.base_points BETWEEN v.min_points AND v.max_points AND v.weight=1
		${lock ? 'FOR SHARE OF a' : ''}
	`, [binding.activityId, binding.policyVersionId, entry.rule.points]);
	if (!settings) return null;
	const legacy = { ...settings, activityId:binding.activityId, semesterId, approvalRef:binding.approvalRef,
		criterionId:binding.criterionId, policyVersionId:binding.policyVersionId };
	const { resolution } = await readActivityPolicy(db, activity, async () => [legacy], lock);
	return resolution.kind === 'resolved' ? {
		binding, semesterId, mode:binding.mode, legacy:resolution.policy, rule:entry.rule, interpretation:historical.policy,
	} satisfies ActivityBaseConfiguration : null;
}

type NumericBaseConfiguration = Extract<ActivityBaseConfiguration, { mode: 'required_numeric_base' }>;

export async function recordActivityBaseRuleLink(db: PoolClient, scoreId: string, { binding, rule }: NumericBaseConfiguration) {
	await db.query(`INSERT INTO "TrainingScoreRuleLink" (score_id,activity_id,semester_id,policy_key,interpretation_revision,rule_key)
		VALUES ($1,$2,$3,$4,$5,$6)`, [scoreId,binding.activityId,binding.semesterId,binding.policyKey,binding.interpretationRevision,rule.key]);
}

export async function hasActivityBaseRuleLink(db: PoolClient, scoreId: string, { binding, rule }: NumericBaseConfiguration) {
	const { rowCount } = await db.query(`SELECT FROM "TrainingScoreRuleLink"
		WHERE score_id=$1 AND activity_id=$2 AND semester_id=$3 AND policy_key=$4 AND interpretation_revision=$5 AND rule_key=$6`,
	[scoreId,binding.activityId,binding.semesterId,binding.policyKey,binding.interpretationRevision,rule.key]);
	return rowCount === 1;
}
