import type { PoolClient } from 'pg';

type Activity = { activityId: string; scoringSemesterId: string | null };
type PolicyVersion = { criterionId: string; semesterId: string; policyVersionId: string };

/** Published, effective binding supplied by the activity and policy owners. */
export interface PublishedActivityPolicy extends PolicyVersion {
	activityId: string;
	fixedPoints: string;
	criterionMax: string;
	approvalRef: string;
}

export type ActivityPolicySource = (db: PoolClient, activityId: string, semesterId: string) => Promise<readonly PublishedActivityPolicy[]>;

type PolicyResolution = { kind: 'resolved'; policy: PublishedActivityPolicy } | { kind: 'missing' | 'ambiguous' | 'incompatible' };
const storedPoints = /^(?:0|[1-9][0-9]{0,5})(?:\.[0-9]{1,2})?$/;

export function resolveActivityPolicy(activity: Activity, bindings: readonly PublishedActivityPolicy[], versions: readonly PolicyVersion[]): PolicyResolution {
	if (activity.scoringSemesterId === null) return { kind: 'missing' };
	const applicable = bindings.filter(row => row.activityId === activity.activityId && row.semesterId === activity.scoringSemesterId);
	if (applicable.length !== 1) return { kind: applicable.length ? 'ambiguous' : 'missing' };
	const binding = applicable[0];
	if (!binding.approvalRef.trim() || !storedPoints.test(binding.fixedPoints) ||
		!storedPoints.test(binding.criterionMax) || Number(binding.criterionMax) <= 0 ||
		!versions.some(version => version.policyVersionId === binding.policyVersionId &&
			version.criterionId === binding.criterionId && version.semesterId === binding.semesterId)) {
		return { kind: 'incompatible' };
	}
	return { kind: 'resolved', policy: binding };
}

/** Read owner evidence inside the same snapshot as attendance. No legacy fields imply approval. */
export async function readActivityPolicy(db: PoolClient, activity: Activity, source: ActivityPolicySource, lock = false) {
	const semesterId = activity.scoringSemesterId;
	const bindings = semesterId === null ? [] : await source(db, activity.activityId, semesterId);
	const applicable = bindings.filter(row => row.activityId === activity.activityId && row.semesterId === semesterId);
	const versions = await db.query<PolicyVersion & { activationAt: string; activatedAt: string; version: number }>(`SELECT
		v.policy_version_id::text AS "policyVersionId", v.criterion_id::text AS "criterionId", v.semester_id::text AS "semesterId",
		v.activation_at::text AS "activationAt", v.activated_at::text AS "activatedAt", v.version
		FROM "ScoringPolicyVersion" v JOIN "Semester" s USING (semester_id)
		WHERE v.semester_id = $1 AND v.policy_version_id::text = ANY($2::text[])
			AND isfinite(v.activated_at) AND isfinite(v.activation_at)
			AND greatest(v.activation_at, v.activated_at) <= s.starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
		ORDER BY v.policy_version_id ${lock ? 'FOR SHARE OF s, v' : ''}`, [semesterId, applicable.map(row => row.policyVersionId)]);
	const resolution = resolveActivityPolicy(activity, applicable, versions.rows);
	return { resolution, evidence: {
		bindings: applicable.map(row => [row.activityId, row.semesterId, row.criterionId, row.policyVersionId,
			row.fixedPoints, row.criterionMax, row.approvalRef]).sort(),
		versions: versions.rows,
		status: resolution.kind,
	} };
}
