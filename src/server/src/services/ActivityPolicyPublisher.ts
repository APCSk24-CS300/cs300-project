import type { Pool, PoolClient } from 'pg';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { fenceFacultyAuthority } from '../repositories/FacultyAuthorityRepository.ts';
import { fixedActivityBaseRule, hasCompatibleLegacyAward } from '../repositories/LegacyScoringConfiguration.ts';
import { readHistoricalTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { attendanceAccess, Function7Error } from './Function7Access.ts';

type Publication = {
	actor: string; activityId: string; semesterId: string; policyKey: string; interpretationRevision: string;
	approvalRef: string; publicationRef: string; reason: string;
} & ({ mode: 'participation_only' | 'outcome_deferred' } |
	{ mode: 'required_numeric_base'; ruleKey: string; policyVersionId: string; criterionId: string });

/** The verifier certifies the exact proposal on the publishing transaction. */
export class ActivityPolicyPublisher {
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly operators: ReadonlySet<string>,
		private readonly verifyApproval: (db: PoolClient, input: Readonly<Publication>) =>
			Promise<{ approvedBy: string; approvedAt: string } | null>) {}

	async publish(input: Publication) {
		if (!this.operators.has(input.actor)) throw new Function7Error(403, 'FORBIDDEN', 'Activity publication authority is required');
		if (![input.approvalRef, input.publicationRef, input.reason].every(value => value.trim())) {
			throw new Function7Error(422, 'VALIDATION_FAILED', 'Supply approval and publication references and a reason');
		}
		return withTransaction(this.pool, async db => {
			// Match the Activity-first lock order used by registration and participation writers.
			await db.query('SELECT 1 FROM "Activity" WHERE activity_id=$1 FOR UPDATE', [input.activityId]);
			if (!await fenceFacultyAuthority(db)) throw new Function7Error(409, 'EVIDENCE_CONFLICT', 'Activity authority is changing');
			const head = await attendanceAccess(db, input.actor, input.activityId, true, 'activity.manage');
			if (head.officeOverride) throw new Function7Error(403, 'FORBIDDEN', 'Explicit Activity assignment is required');
			const { rows: [activity] } = await db.query<{ semester: string | null; published: boolean }>(`
				SELECT a.scoring_semester_id::text AS semester,
					(EXISTS (SELECT FROM "ParticipationListVersion" WHERE activity_id=$1)
					OR EXISTS (SELECT FROM "ActivityScoreAwardClaim" WHERE activity_id=$1)
					OR EXISTS (SELECT FROM "ActivityAwardCandidate" WHERE activity_id=$1)
					OR EXISTS (SELECT FROM "ActivityTrainingPolicy" WHERE activity_id=$1)) AS published
				FROM "Activity" a WHERE a.activity_id=$1`, [input.activityId]);
			if (activity.published || activity.semester !== input.semesterId) {
				throw new Function7Error(409, 'INVALID_STATE', 'The Activity already has published history or a different designated semester');
			}
			await db.query('SELECT 1 FROM "Semester" WHERE semester_id=$1 FOR SHARE', [input.semesterId]);
			const policy = await readHistoricalTrainingPolicy(db, input.semesterId);
			if (policy.kind !== 'resolved' || policy.binding.policyKey !== input.policyKey ||
				policy.binding.interpretationRevision !== input.interpretationRevision) {
				throw new Function7Error(409, 'SCORING_CONFIGURATION_REQUIRED', 'The designated semester policy is unavailable or changed');
			}
			const approval = await this.verifyApproval(db, input);
			if (!approval?.approvedBy.trim() || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(approval.approvedAt) ||
				!Number.isFinite(Date.parse(approval.approvedAt))) {
				throw new Function7Error(503, 'SCORING_CONFIGURATION_REQUIRED', 'Verified Activity approval is unavailable');
			}
			let numeric = [null, null, null] as [string | null, string | null, string | null];
			if (input.mode === 'required_numeric_base') {
				const rule = fixedActivityBaseRule(policy.policy, input.ruleKey);
				if (rule?.points == null || !await hasCompatibleLegacyAward(db, { ...input, points: rule.points })) {
					throw new Function7Error(422, 'VALIDATION_FAILED', 'The fixed rule and legacy tuple are incompatible');
				}
				await db.query(`INSERT INTO "ActivityScore" (activity_id,policy_version_id,base_points) VALUES ($1,$2,$3)
					ON CONFLICT (activity_id,policy_version_id) DO NOTHING`, [input.activityId, input.policyVersionId, rule.points]);
				const saved = await db.query(`SELECT 1 FROM "ActivityScore"
					WHERE activity_id=$1 AND policy_version_id=$2 AND base_points=$3 FOR SHARE`,
					[input.activityId, input.policyVersionId, rule.points]);
				if (!saved.rowCount) throw new Function7Error(409, 'EVIDENCE_CONFLICT', 'The existing ActivityScore base differs from the approved rule');
				numeric = [input.ruleKey, input.criterionId, input.policyVersionId];
			}
			const { rows: [binding] } = await db.query(`WITH clock AS MATERIALIZED (SELECT clock_timestamp() AS now)
				INSERT INTO "ActivityTrainingPolicy" (activity_id,semester_id,policy_key,interpretation_revision,mode,
					base_rule_key,criterion_id,policy_version_id,approved_by_user_id,approval_ref,publication_ref,approved_at,published_at)
				SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now FROM clock WHERE $12::timestamptz<=now
				RETURNING *`, [input.activityId, input.semesterId, input.policyKey, input.interpretationRevision, input.mode,
				...numeric, approval.approvedBy, input.approvalRef, input.publicationRef, approval.approvedAt]);
			if (!binding) throw new Function7Error(409, 'INVALID_STATE', 'Activity approval cannot be in the future');
			await writeAudit(db, { actorUserId: input.actor, entityType: 'ActivityTrainingPolicy', entityId: input.activityId,
				action: 'training.activity.publish', reason: input.reason, after: binding });
			return binding;
		});
	}
}
