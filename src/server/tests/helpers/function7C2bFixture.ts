import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { claimActivityAward, lockActivityAward } from '../../src/repositories/ActivityAwardRepository.ts';
import type { PublishedActivityPolicy } from '../../src/services/Function7Policy.ts';
import { applyActivityAwardMigration, applyConfirmationReplayMigration } from './function7Postgres.ts';

export const historicalPolicy: PublishedActivityPolicy = {
	activityId: 'F7-ACT', criterionId: '1', semesterId: '1', policyVersionId: '1',
	fixedPoints: '12.75', criterionMax: '10.00', approvalRef: 'isolated-c2b-policy',
};
export const laterPolicy: PublishedActivityPolicy = { ...historicalPolicy, semesterId: '2', policyVersionId: '2',
	fixedPoints: '4.00', approvalRef: 'isolated-c2b-later-policy' };

export async function seedConfirmationFixture(pool: Pool, late = false, completedAt?: string | null) {
	await applyActivityAwardMigration(pool);
	await applyConfirmationReplayMigration(pool);
	await pool.query(`INSERT INTO "Semester" VALUES (2,'Q22627','2027-01-01','2027-04-30');
		INSERT INTO "ScoreCriterion" (code,name) VALUES ('C2B','C2b fixture');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,activated_at,weight,min_points,max_points,semester_cap)
		VALUES (1,1,'2026-08-31T17:00Z','2026-08-01T00:00Z',1,0,20,10),
			(1,2,'2026-12-31T17:00Z','2026-10-01T00:00Z',1,0,20,10);
		INSERT INTO "ActivityScore" VALUES ('F7-ACT',1,12.75);
		UPDATE "Activity" SET scoring_semester_id=1, second_semester_id=2, status='completed' WHERE activity_id='F7-ACT';
		UPDATE "Registration" SET status='confirmed', confirmed_at=now() WHERE registration_id=3;
		INSERT INTO "RegistrationSession" VALUES (1,'F7-ACT',2);`);
	if (completedAt === null) return;
	await pool.query(`INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
		VALUES ('f7-manager','Activity','F7-ACT','activity.transition','Isolated completion','{"status":"ongoing"}',
			jsonb_build_object('status','completed','completedAt',COALESCE($2::text,to_char(clock_timestamp() AT TIME ZONE 'UTC' - $1::interval,
				'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))))`, [late ? '121 hours' : '1 hour', completedAt]);
}

export async function fixtureAppealAward(pool: Pool, registrationId: string, beforeCredit?: () => Promise<void>) {
	const studentId = `f7-s${registrationId}`;
	return withTransaction(pool, async db => {
		const scope = { activityId: 'F7-ACT', studentId };
		const credited = await lockActivityAward(db, scope, historicalPolicy);
		if (credited.kind !== 'unclaimed') return credited;
		const { rows: [appeal] } = await db.query<{ id: string }>(`INSERT INTO "Appeal" (submitted_by_user_id,activity_id,type,
			issue_type,description,status,reviewed_by_user_id,response,reviewed_at) VALUES
			($1,'F7-ACT','score_correction','missing_score','Isolated appeal','approved','f7-manager','Fixture approval',now())
			RETURNING appeal_id::text AS id`, [studentId]);
		return claimActivityAward(db, scope, historicalPolicy, { origin: 'internal_appeal', appealId: appeal.id },
			async (client: PoolClient) => {
				await beforeCredit?.();
				const { rows: [score] } = await client.query<{ id: string }>(`WITH p AS (
					INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES ($1,'f7-manager') RETURNING participation_id
				) INSERT INTO "TrainingScore" (participation_id,policy_version_id,criterion_id,semester_id,
					base_points,weighted_points,points_awarded,awarded_by_user_id)
					SELECT participation_id,1,1,1,$2,$2,$2,'f7-manager' FROM p RETURNING score_id::text AS id`,
				[registrationId, historicalPolicy.fixedPoints]);
				return score.id;
			});
	});
}
