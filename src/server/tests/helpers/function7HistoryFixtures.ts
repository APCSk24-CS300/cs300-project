import type { Pool } from 'pg';

export const historyFixtureCompletion = new Date('2026-12-01T03:00:00Z');

// Controlled business records for the isolated UC-23 fixture. Production routes never seed audit evidence.
export async function seedFunction7History(pool: Pool, completion = historyFixtureCompletion) {
	await pool.query(`
		INSERT INTO "Semester" (semester_id, quarter_academic_year, starts_at, ends_at)
			VALUES (2,'Q12027','2027-01-01','2027-03-31');
		INSERT INTO "Activity" (activity_id, title, status, organization_id, category_id, semester_id, second_semester_id,
			scoring_semester_id, registration_opens_at, registration_closes_at, created_by_user_id, min_attended_sessions)
		SELECT 'F7-' || fixture.name, fixture.name, fixture.status, 1, 1, 1, fixture.second_term, COALESCE(fixture.second_term, 1),
			'2026-11-01', '2026-11-05', 'f7-manager', 1
		FROM (VALUES ('PENDING','completed',2), ('VERIFIED','completed',NULL), ('CORRECTED','completed',NULL),
			('MISSING','completed',NULL), ('UNSUPPORTED','completed',NULL), ('LEGACY','completed',NULL),
			('FOREIGN','completed',NULL), ('OVERDUE','completed',NULL), ('ONGOING','ongoing',NULL)) fixture(name,status,second_term);
		INSERT INTO "ActivityManage" (activity_id, user_id)
			SELECT activity_id, 'f7-manager' FROM "Activity" WHERE activity_id <> 'F7-ACT';
		INSERT INTO "ActivitySchedule" (activity_id, starts_at, ends_at, location)
			SELECT activity_id, '2026-11-08', '2026-11-08 01:00Z', 'Fixture lab'
			FROM "Activity" WHERE activity_id <> 'F7-ACT' ORDER BY activity_id;
		INSERT INTO "ActivitySchedule" (activity_id, starts_at, ends_at, location)
			VALUES ('F7-CORRECTED','2026-11-09','2026-11-09 01:00Z','Fixture lab');
		INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,confirmed_at)
			SELECT activity_id, CASE WHEN activity_id='F7-FOREIGN' THEN 'f7-s2' ELSE 'f7-s1' END, 1, 'confirmed', now()
			FROM "Activity" WHERE activity_id <> 'F7-ACT' ORDER BY activity_id;
		INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id)
			SELECT r.activity_id, r.registration_id, min(s.schedule_id)
			FROM "Registration" r JOIN "ActivitySchedule" s USING (activity_id)
			WHERE r.activity_id NOT IN ('F7-ACT','F7-UNSUPPORTED') GROUP BY r.activity_id, r.registration_id;
		INSERT INTO "Attendance" (activity_id,registration_id,schedule_id,status,recorded_by_user_id)
			SELECT rs.activity_id, rs.registration_id, rs.schedule_id,
				CASE WHEN rs.activity_id='F7-CORRECTED' THEN 'absent' ELSE 'attended' END, 'f7-manager'
			FROM "RegistrationSession" rs WHERE rs.activity_id <> 'F7-ACT';
		INSERT INTO "Attendance" (activity_id,registration_id,schedule_id,status,recorded_by_user_id)
			SELECT r.activity_id, r.registration_id, max(s.schedule_id), 'attended', 'f7-manager'
			FROM "Registration" r JOIN "ActivitySchedule" s USING (activity_id)
			WHERE r.activity_id='F7-CORRECTED' GROUP BY r.activity_id,r.registration_id;
	`);
	await pool.query(`
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values,occurred_at)
		SELECT 'f7-manager','Activity',activity_id,'activity.transition','Fixture transition',
			'{"status":"ongoing"}','{"status":"completed"}',
			CASE activity_id WHEN 'F7-CORRECTED' THEN $1::timestamptz - interval '1 day'
				WHEN 'F7-OVERDUE' THEN $1::timestamptz - interval '7 days' ELSE $1::timestamptz END
		FROM "Activity" WHERE activity_id NOT IN ('F7-ACT','F7-LEGACY','F7-ONGOING')`, [completion]);
	await pool.query(`
		INSERT INTO "Participation" (registration_id,verified_by_user_id,verified_at,invalidated_at)
		SELECT registration_id,'f7-manager',$1::timestamptz + interval '1 hour',
			CASE WHEN activity_id='F7-CORRECTED' THEN $1::timestamptz + interval '2 hours' END
		FROM "Registration" WHERE activity_id IN ('F7-VERIFIED','F7-CORRECTED','F7-FOREIGN')`, [completion]);
	await pool.query(`
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values,occurred_at)
		SELECT 'f7-manager','Registration',registration_id::text, 'participation.verify','Committed verification fixture',
			NULL::jsonb,jsonb_build_object('activityId',activity_id,'registrationId',registration_id::text,
				'participationId','987','creditOutcome','awarded'), $1::timestamptz + interval '1 hour'
		FROM "Registration" WHERE activity_id='F7-MISSING'
		UNION ALL
		SELECT 'f7-manager','Registration',registration_id::text, 'participation.verify','Mismatched audit fixture',
			NULL::jsonb,jsonb_build_object('activityId','F7-FOREIGN','registrationId',registration_id::text,
				'participationId','988','creditOutcome','awarded'), $1::timestamptz + interval '1 hour'
		FROM "Registration" WHERE activity_id='F7-PENDING'
		UNION ALL
		SELECT 'f7-manager','Registration',registration_id::text, 'attendance.correct','Unchanged attendance fixture',
			'{"status":"attended"}'::jsonb,jsonb_build_object('activityId',activity_id,
				'registrationId',registration_id::text,'status','attended'), $1::timestamptz + interval '2 hours'
		FROM "Registration" WHERE activity_id='F7-VERIFIED'
		UNION ALL
		SELECT 'f7-manager','Registration',registration_id::text, 'attendance.correct','Committed correction fixture',
			'{"status":"attended"}'::jsonb,jsonb_build_object('activityId',activity_id,
				'registrationId',registration_id::text,'status','absent'), $1::timestamptz + interval '2 hours'
		FROM "Registration" WHERE activity_id='F7-CORRECTED'`, [completion]);
	const registrations = await pool.query<{ activity_id: string; id: string }>(`
		SELECT activity_id, registration_id::text AS id FROM "Registration" WHERE activity_id <> 'F7-ACT'`);
	return Object.fromEntries(registrations.rows.map(row => [row.activity_id, row.id]));
}
