import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { vietnamSemesterStart } from './SemesterRepository.ts';
import type { readDeclarativeWorkflowPolicy } from './TrainingPolicyRepository.ts';

type BoundPolicy = Extract<Awaited<ReturnType<typeof readDeclarativeWorkflowPolicy>>, { kind: 'resolved' }>;
type Identity = Pick<BoundPolicy['binding'], 'semesterId' | 'policyKey' | 'interpretationRevision' | 'packageDigest'>;
type Projection = {
	ruleKey: string;
	criterionId: string;
	policyVersionId: string;
	approvalRef: string;
	activationAt: string;
	activatedAt: string;
};

export function declarativeCriterionCode(identity: Identity, ruleKey: string) {
	const digest = createHash('sha256').update(JSON.stringify([
		identity.policyKey, identity.interpretationRevision, identity.packageDigest, identity.semesterId, ruleKey,
	])).digest('base64url');
	// Keep the full digest inside the existing Admin criterion code's 50-character limit.
	return 'TP03V1-' + digest;
}

const dbId = (value: unknown) => typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) &&
	BigInt(value) <= 9223372036854775807n;
const instant = (value: unknown) => typeof value === 'string' &&
	/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(value) &&
	Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 19) === value.slice(0, 19);

function sealedProjection(value: unknown, ruleKey: string): Projection | undefined {
	if (!Array.isArray(value)) return;
	const projected = value.filter((entry): entry is Projection =>
		entry !== null && typeof entry === 'object' && entry.ruleKey === ruleKey);
	const [entry] = projected;
	if (projected.length !== 1 || !dbId(entry.criterionId) || !dbId(entry.policyVersionId) ||
		!instant(entry.activationAt) || !instant(entry.activatedAt) || typeof entry.approvalRef !== 'string' ||
		!entry.approvalRef || entry.approvalRef.length > 500 || entry.approvalRef !== entry.approvalRef.trim() ||
		entry.approvalRef.includes('\0')) return;
	if (value.some(other => other !== entry && other &&
		(other.criterionId === entry.criterionId || other.policyVersionId === entry.policyVersionId))) return;
	return entry;
}

/** Resolve a fixed declarative award against the exact tuple named in the immutable semester seal. */
export async function readDeclarativeScoreProjection(db: Pick<PoolClient, 'query'>, bound: BoundPolicy,
	ruleKey: string, lane: 'base_activity' | 'recognition', points: number, lock: boolean) {
	const { binding, compiled } = bound;
	const capability = compiled.interpretation.rules[ruleKey];
	const rule = capability?.rule;
	const courseFeedback = lane === 'base_activity' && ruleKey === '2.2.course-feedback' &&
		capability?.baseProjection === 'semester_assessment' && points === 5;
	if (binding.packageDigest !== compiled.digest || binding.policyKey !== compiled.policyKey ||
		binding.interpretationRevision !== compiled.evaluator || !rule?.metadata.scoring.allowedLanes.includes(lane) ||
		(rule.metadata.scoring.calculation !== 'fixed_integer' && !courseFeedback) || points !== rule.metadata.points ||
		!Number.isInteger(points) || points <= 0 || points > 999999) return null;
	const entry = sealedProjection(binding.db03Projections, ruleKey);
	if (!entry) return null;
	const { rowCount } = await db.query(`
		SELECT 1 FROM "ScoringPolicyVersion" v JOIN "Semester" s USING (semester_id)
		JOIN "ScoreCriterion" c USING (criterion_id)
		WHERE (v.semester_id,v.criterion_id,v.policy_version_id)=($1,$2,$3)
		  AND c.code=$4 AND c.is_active AND v.weight=1
		  AND v.min_points=$5 AND v.max_points=$5 AND v.semester_cap=999999.99
		  AND isfinite(v.activation_at) AND isfinite(v.activated_at)
		  AND v.activation_at=$6 AND v.activated_at=$7
		  AND v.activated_at <= $8::timestamptz AND $8::timestamptz <= statement_timestamp()
		  AND v.activation_at <= statement_timestamp()
		  AND v.activation_at <= CASE WHEN $9='current' THEN $8::timestamptz ELSE (${vietnamSemesterStart}) END
		${lock ? 'FOR SHARE OF s,c,v' : ''}
	`, [binding.semesterId, entry.criterionId, entry.policyVersionId, declarativeCriterionCode(binding, ruleKey), points,
		entry.activationAt, entry.activatedAt, binding.boundAt, binding.mode]);
	return rowCount === 1 ? { criterionId: entry.criterionId, policyVersionId: entry.policyVersionId,
		approvalRef: entry.approvalRef } : null;
}
