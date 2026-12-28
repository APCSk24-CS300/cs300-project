import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { RegistrationRepository } from '../../src/repositories/RegistrationRepository.ts';
import { ManagerActivityRepository } from '../../src/repositories/ManagerActivityRepository.ts';
import { RegistrationService } from '../../src/services/RegistrationService.ts';
import { hasVerifiedCancellationCutoff } from '../../src/services/ActivityEligibilityEvidence.ts';

export async function verifyActivityClock(owner: Pool, connectionString: string) {
	const runtime = new Pool({ connectionString });
	try {
		const identity = await runtime.query(`SELECT current_user,session_user,rolsuper,rolbypassrls,
			current_setting('p2.fixture_tag',true) AS tag FROM pg_roles WHERE rolname=current_user`);
		assert.deepEqual(identity.rows[0],{current_user:'app_runtime',session_user:'app_runtime',rolsuper:false,
			rolbypassrls:false,tag:process.env.P2_FIXTURE_TAG});
		await owner.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active,must_change_password)
			VALUES ('p2-student','p2@example.invalid','unused','P2 fixture',true,false);
			INSERT INTO "Student"(user_id,major_id,faculty_id,enrollment_year) VALUES ('p2-student','SEED-MAJ-SE','SEED-FAC-IT',2026);
			INSERT INTO "Activity"(activity_id,organization_id,title,category_id,semester_id,scoring_semester_id,capacity,
				registration_opens_at,registration_closes_at,status,created_by_user_id,min_attended_sessions)
			SELECT 'P2-CLOCK',organization_id,'P2 fixture',category_id,semester_id,semester_id,10,
				now()-interval '8 days',now()-interval '7 days','published',created_by_user_id,1 FROM "Activity" WHERE semester_id=20261 LIMIT 1;
			INSERT INTO "ActivitySchedule"(activity_id,starts_at,ends_at,location,is_mandatory) VALUES
				('P2-CLOCK',now()-interval '2 days',now()-interval '1 day','Past',true),
				('P2-CLOCK',now()+interval '1 hour',now()+interval '2 hours','Later',false)`);
		const { rows:[row] } = await owner.query(`INSERT INTO "Registration"(activity_id,user_id,attempt_number,status,registered_at,confirmed_at)
			VALUES ('P2-CLOCK','p2-student',1,'confirmed',now()-interval '7 days',now()-interval '7 days')
			RETURNING registration_id::text AS id,registered_at`);
		const clock = new ManagerActivityRepository(runtime);
		await clock.completeElapsed('P2-');
		assert.equal((await clock.transition('P2-CLOCK','ongoing',null,'SEED-ADMIN')).kind,'ok');
		assert.equal((await clock.transition('P2-CLOCK','completed',null,'SEED-ADMIN')).kind,'invalid_transition');
		const cancelledAt = new Date(row.registered_at.getTime()+3600000);
		const service = new RegistrationService(new RegistrationRepository(runtime),()=>cancelledAt);
		assert.equal((await service.cancelMine('p2-student',row.id)).kind,'ok');
		assert.deepEqual((await runtime.query('SELECT decided_at,decided_by_user_id FROM "Registration" WHERE registration_id=$1',[row.id])).rows,
			[{decided_at:cancelledAt,decided_by_user_id:null}]);
		const db = await runtime.connect();
		try {
			assert.ok(await hasVerifiedCancellationCutoff(db,'P2-CLOCK'));
			await db.query('BEGIN');
			await db.query('UPDATE "Registration" SET decided_at=NULL WHERE registration_id=$1',[row.id]);
			assert.equal(await hasVerifiedCancellationCutoff(db,'P2-CLOCK'),false);
			await db.query('ROLLBACK');
		} finally { db.release(); }
		await owner.query(`UPDATE "ActivitySchedule" SET starts_at=now()-interval '5 hours',ends_at=now()-interval '1 hour'
			WHERE activity_id='P2-CLOCK' AND location='Later';
			UPDATE "Activity" SET status='published' WHERE activity_id='P2-CLOCK'`);
		// Force failure on the second transition. The automatic start must roll back too.
		await owner.query(`CREATE FUNCTION p2_clock_failure() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN RAISE EXCEPTION 'fixture rollback'; END $$;
			CREATE TRIGGER p2_rollback BEFORE INSERT ON "AuditLog" FOR EACH ROW
			WHEN (NEW.entity_id='P2-CLOCK' AND NEW.after_values->>'status'='completed')
			EXECUTE FUNCTION p2_clock_failure()`);
		await clock.completeElapsed('P2-');
		assert.equal((await owner.query(`SELECT status FROM "Activity" WHERE activity_id='P2-CLOCK'`)).rows[0].status,'published');
		await owner.query('DROP TRIGGER p2_rollback ON "AuditLog"; DROP FUNCTION p2_clock_failure()');
		const lock = await owner.connect();
		try {
			await lock.query('BEGIN');
			await lock.query(`SELECT FROM "Activity" WHERE activity_id='P2-CLOCK' FOR UPDATE`);
			await clock.completeElapsed('P2-');
			await lock.query(`UPDATE "Activity" SET status='cancelled' WHERE activity_id='P2-CLOCK'`);
			await lock.query('COMMIT');
		} finally { lock.release(); }
		await clock.completeElapsed('P2-');
		assert.equal((await owner.query(`SELECT status FROM "Activity" WHERE activity_id='P2-CLOCK'`)).rows[0].status,'cancelled');
		await owner.query(`UPDATE "Activity" SET status='published' WHERE activity_id='P2-CLOCK'`);
		await Promise.all([clock.completeElapsed('P2-'),clock.completeElapsed('P2-')]);
		await clock.completeElapsed('P2-');
		const anchors = await runtime.query(`SELECT a.status,l.actor_user_id,l.after_values->>'producer' AS producer,
			(l.after_values->>'completedAt')::timestamptz BETWEEN now()-interval '1 minute' AND clock_timestamp() AS actual
			FROM "Activity" a JOIN "AuditLog" l ON l.entity_id=a.activity_id
			WHERE a.activity_id='P2-CLOCK' AND l.action='activity.transition' AND l.after_values->>'status'='completed'`);
		assert.deepEqual(anchors.rows,[{status:'completed',actor_user_id:null,producer:'activity_clock',actual:true}]);
	} finally { await runtime.end(); }
}
