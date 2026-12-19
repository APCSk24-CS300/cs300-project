import type { Pool } from 'pg';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { fenceFacultyAuthority } from '../repositories/FacultyAuthorityRepository.ts';
import { fixedActivityBaseRule, hasCompatibleLegacyAward } from '../repositories/LegacyScoringConfiguration.ts';
import { readHistoricalTrainingPolicy, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { fingerprint } from './Function7PreviewService.ts';
import { attendanceAccess, Function7Error } from './Function7Access.ts';

type Publication = {
	actor: string; activityId: string; semesterId: string; policyKey: string; interpretationRevision: string;
	publicationRef: string; reason: string;
} & ({ mode: 'participation_only' | 'outcome_deferred' } |
	{ mode: 'required_numeric_base'; ruleKey: string; policyVersionId: string; criterionId: string });

/** The assigned organizer selects configuration under the Activity lock. */
export class ActivityPolicyPublisher {
	constructor(private readonly pool: Pick<Pool, 'connect'>) {}

	async publish(input: Publication) {
		if (![input.publicationRef, input.reason].every(value => value.trim())) {
			throw new Function7Error(422, 'VALIDATION_FAILED', 'Supply a publication reference and a reason');
		}
		return withTransaction(this.pool, async db => {
			// Match the Activity-first lock order used by registration and participation writers.
			await db.query('SELECT 1 FROM "Activity" WHERE activity_id=$1 FOR UPDATE', [input.activityId]);
			if (!await fenceFacultyAuthority(db)) throw new Function7Error(409, 'EVIDENCE_CONFLICT', 'Activity authority is changing');
			const head = await attendanceAccess(db, input.actor, input.activityId, true, 'activity.manage');
			if (head.officeOverride) throw new Function7Error(403, 'FORBIDDEN', 'Explicit Activity assignment is required');
			const { rows:[storage] } = await db.query<{ allowed:boolean }>(`
				SELECT has_table_privilege('"ActivityTrainingPolicy"','INSERT') AS allowed`);
			if (!storage.allowed) throw new Function7Error(503,'SCORING_CONFIGURATION_REQUIRED','Activity policy publication is unavailable');
			const requestFingerprint = fingerprint(input);
			const { rows:[replay] } = await db.query(`
				SELECT b.* FROM "ActivityTrainingPolicy" b JOIN "AuditLog" a
				  ON a.entity_type='ActivityTrainingPolicy' AND a.entity_id=b.activity_id
				WHERE b.activity_id=$1 AND b.approved_by_user_id=$2 AND a.actor_user_id=$2
				  AND a.action='training.activity.publish' AND a.after_values->>'requestFingerprint'=$3
			`,[input.activityId,input.actor,requestFingerprint]);
			if (replay) return replay;
			const { rows: [activity] } = await db.query<{ semester: string | null; categoryId: string | null; published: boolean }>(`
				SELECT a.scoring_semester_id::text AS semester, a.category_id::text AS "categoryId",
					(EXISTS (SELECT FROM "ParticipationListVersion" WHERE activity_id=$1)
					OR EXISTS (SELECT FROM "ActivityScoreAwardClaim" WHERE activity_id=$1)
					OR EXISTS (SELECT FROM "ActivityAwardCandidate" WHERE activity_id=$1)
					OR EXISTS (SELECT FROM "ActivityTrainingPolicy" WHERE activity_id=$1)) AS published
				FROM "Activity" a WHERE a.activity_id=$1`, [input.activityId]);
			if (activity.published || activity.semester !== input.semesterId) {
				throw new Function7Error(409, 'INVALID_STATE', 'The Activity already has published history or a different designated semester');
			}
			if (!activity.categoryId) throw new Function7Error(422, 'VALIDATION_FAILED', 'Select an Activity category before configuring scoring');
			await db.query('SELECT 1 FROM "Semester" WHERE semester_id=$1 FOR SHARE', [input.semesterId]);
			const policy = await readHistoricalTrainingPolicy(db, input.semesterId);
			if (policy.kind !== 'resolved' || policy.binding.policyKey !== input.policyKey ||
				policy.binding.interpretationRevision !== input.interpretationRevision ||
				await trainingPolicyRetiredForWrites(db, policy.binding.policyKey)) {
				throw new Function7Error(409, 'SCORING_CONFIGURATION_REQUIRED', 'The designated semester policy is unavailable or changed');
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
				SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now,now FROM clock
				RETURNING *`, [input.activityId, input.semesterId, input.policyKey, input.interpretationRevision, input.mode,
					...numeric, input.actor, `organizer-selection:${input.publicationRef}`, input.publicationRef]);
			await writeAudit(db, { actorUserId: input.actor, entityType: 'ActivityTrainingPolicy', entityId: input.activityId,
				action: 'training.activity.publish', reason: input.reason, after: { ...binding, categoryId: activity.categoryId, requestFingerprint } });
			return binding;
		});
	}
}
