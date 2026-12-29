import assert from 'node:assert/strict';
import type {Pool} from 'pg';

/** Explicit synthetic data for the PostgreSQL Discovery integration fixtures.
 * The caller must provide a freshly initialized, disposable owner database.
 * This does not change schema, ACLs, RLS, scoring bindings or migration history.
 */
export async function seedDiscoveryCategory(pool:Pool) {
 await pool.query(`INSERT INTO "ActivityCategory" (category_id,name)
   SELECT COALESCE((SELECT max(category_id) FROM "ActivityCategory"),0)+1,'Community Service'
   WHERE NOT EXISTS (SELECT 1 FROM "ActivityCategory" WHERE name='Community Service')`);
}

export async function seedDiscoveryFixture(pool:Pool) {
 await seedDiscoveryCategory(pool);
 await pool.query(`
   INSERT INTO "Faculty" (faculty_id,code,name)
     VALUES ('F1','DISCOVERY_F1','Discovery fixture faculty')
     ON CONFLICT (faculty_id) DO NOTHING;
   INSERT INTO "User" (user_id,email,password_hash,full_name,is_active) VALUES
     ('student-db','student-db@discovery.example.invalid','fixture-hash','Discovery Student',true),
     ('student-http','student-http@discovery.example.invalid','fixture-hash','Discovery HTTP Student',true),
     ('manager-db','manager-db@discovery.example.invalid','fixture-hash','Discovery Manager',true),
     ('manager-http','manager-http@discovery.example.invalid','fixture-hash','Discovery HTTP Manager',true)
     ON CONFLICT (user_id) DO NOTHING;
   INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES
     ('student-db','F1',2024),('student-http','F1',2024)
     ON CONFLICT (user_id) DO NOTHING;
   INSERT INTO "Manager" (user_id) VALUES ('manager-db'),('manager-http')
     ON CONFLICT (user_id) DO NOTHING;
   INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,scoring_semester_id,
     capacity,registration_opens_at,registration_closes_at,status,created_by_user_id)
     SELECT 'ACTDB1',o.organization_id,'Database activity',c.category_id,s.semester_id,s.semester_id,
       10,now()-interval '1 day',now()+interval '7 days','published','manager-db'
     FROM (SELECT organization_id FROM "Organization" WHERE is_active AND type='club' ORDER BY organization_id LIMIT 1) o
     CROSS JOIN (SELECT category_id FROM "ActivityCategory" WHERE name='Community Service') c
     CROSS JOIN (SELECT semester_id FROM "Semester" ORDER BY starts_at DESC,semester_id DESC LIMIT 1) s
     ON CONFLICT (activity_id) DO NOTHING;
   INSERT INTO "ActivityEligibility" (activity_id,faculty_id)
     SELECT activity_id,'F1' FROM "Activity" WHERE activity_id='ACTDB1'
     ON CONFLICT DO NOTHING;
   INSERT INTO "ActivitySchedule" (activity_id,starts_at,ends_at,location,access_mode)
     SELECT activity_id,now()+interval '8 days',now()+interval '8 days 2 hours','Main campus','offline'
     FROM "Activity" a WHERE a.activity_id='ACTDB1'
       AND NOT EXISTS (SELECT 1 FROM "ActivitySchedule" s WHERE s.activity_id=a.activity_id);
 `);
 assert.equal((await pool.query(`SELECT 1 FROM "Activity" WHERE activity_id='ACTDB1'`)).rowCount,1,
   'Disposable schema must have a seeded active club, semester and category');
 assert.ok((await pool.query(`SELECT 1 FROM "ActivitySchedule" WHERE activity_id='ACTDB1'`)).rowCount,
   'Discovery fixture must contain a schedule');
}
