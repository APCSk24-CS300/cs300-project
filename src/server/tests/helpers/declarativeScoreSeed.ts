import type { PoolClient } from 'pg';
import { declarativeActivityBaseRule } from '../../src/repositories/ActivityTrainingPolicyRepository.ts';
import { declarativeCriterionCode } from '../../src/repositories/DeclarativeScoreProjection.ts';
import type { readBoundDeclarativeTrainingPolicy } from '../../src/repositories/TrainingPolicyRepository.ts';
import { declarativeRecognitionRules } from '../../src/services/RecognitionApproval.ts';

type Bound = Extract<Awaited<ReturnType<typeof readBoundDeclarativeTrainingPolicy>>, { kind: 'resolved' }>;

/** Only for the disposable DB03 fixture. The fixture writer seals these exact IDs in the semester audit. */
export async function seedSyntheticDb03Projections(db: PoolClient,
	policy: Pick<Bound, 'compiled'> & { binding: Pick<Bound['binding'],
		'semesterId' | 'policyKey' | 'interpretationRevision' | 'packageDigest'> }, fixtureActivation: string) {
	const { binding, compiled } = policy;
	const baseRules = Object.keys(compiled.interpretation.rules)
		.map(key => declarativeActivityBaseRule(policy, key)).filter(rule => rule !== null);
	const rules = new Map([...baseRules, ...declarativeRecognitionRules(compiled).map(({ rule }) => rule)]
		.map(rule => [rule.ruleKey, rule]));
	const projections = [];
	for (const [ruleKey, rule] of rules) {
		const { rows: [criterion] } = await db.query<{ id: string }>(`
			INSERT INTO "ScoreCriterion"(code,name) VALUES ($1,$2) RETURNING criterion_id::text AS id`,
		[declarativeCriterionCode(binding, ruleKey), 'Synthetic DB03 ' + ruleKey]);
		const { rows: [version] } = await db.query<{ id: string }>(`
			INSERT INTO "ScoringPolicyVersion"(criterion_id,semester_id,activation_at,activated_at,weight,min_points,max_points,semester_cap)
			VALUES ($1,$2,$3,$3,1,$4,$4,999999.99) RETURNING policy_version_id::text AS id`,
		[criterion.id, binding.semesterId, fixtureActivation, rule.metadata.points]);
		projections.push({ ruleKey, criterionId: criterion.id, policyVersionId: version.id,
			approvalRef: `synthetic-db03:${binding.semesterId}:${ruleKey}`, activationAt: fixtureActivation, activatedAt: fixtureActivation });
	}
	return projections;
}
