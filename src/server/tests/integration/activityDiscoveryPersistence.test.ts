import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import {ActivityDiscoveryRepository} from '../../src/repositories/ActivityDiscoveryRepository.ts';
import {ActivityDiscoveryService} from '../../src/services/ActivityDiscoveryService.ts';
import {seedDiscoveryCategory,seedDiscoveryFixture} from '../helpers/discoveryPostgres.ts';
const url=process.env.DISCOVERY_TEST_DATABASE_URL;
const migrationTestUrl=process.env.DISCOVERY_MIGRATION_TEST_DATABASE_URL;
test('PostgreSQL catalog, detail and Follow persist together',{skip:!url},async()=>{
 const pool=new Pool({connectionString:url});
 try{
  await seedDiscoveryFixture(pool);
  await pool.query(`INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('F2','DISCOVERY_F2','Second faculty') ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO "ActivityEligibility" (activity_id,faculty_id) SELECT 'ACTDB1','F1' WHERE NOT EXISTS (SELECT 1 FROM "ActivityEligibility" WHERE activity_id='ACTDB1' AND faculty_id='F1')`);
  await pool.query(`UPDATE "Activity" SET title='Ngày hội Tình nguyện',topic='a' WHERE activity_id='ACTDB1'`);
  await pool.query(`DELETE FROM "ActivityEligibleYear" WHERE activity_id='ACTDB1'`);
  await pool.query(`INSERT INTO "ActivityEligibleYear" (activity_id,enrollment_year) VALUES ('ACTDB1',2023),('ACTDB1',2024),('ACTDB1',2025),('ACTDB1',2026) ON CONFLICT DO NOTHING`);
  await pool.query(`UPDATE "ActivitySchedule" SET access_mode='hybrid',location='Main campus, B201',access_link='https://example.edu/meet' WHERE activity_id='ACTDB1'`);
  await pool.query(`INSERT INTO "ScoreCriterion" (criterion_id,code,name,version) OVERRIDING SYSTEM VALUE VALUES (99,'DISCOVERY_FIXTURE_99','Volunteer',1) ON CONFLICT (criterion_id) DO NOTHING`);
  await pool.query(`INSERT INTO "ScoringPolicyVersion" (policy_version_id,criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap,version)
    OVERRIDING SYSTEM VALUE SELECT 99,99,semester_id,now(),1,0,10,10,1 FROM "Activity" WHERE activity_id='ACTDB1' ON CONFLICT (policy_version_id) DO NOTHING`);
  await pool.query(`INSERT INTO "ActivityScore" (activity_id,policy_version_id,base_points) VALUES ('ACTDB1',99,5) ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO "ActivitySchedule" (activity_id,starts_at,ends_at,location,access_mode,access_link) SELECT 'ACTDB1',starts_at+interval '1 day',ends_at+interval '1 day','Online','online','https://example.edu/live' FROM "ActivitySchedule" WHERE activity_id='ACTDB1' AND access_mode='hybrid' AND NOT EXISTS (SELECT 1 FROM "ActivitySchedule" WHERE activity_id='ACTDB1' AND access_mode='online' AND location='Online') LIMIT 1`);
  await pool.query(`DELETE FROM "ActivityAnnouncement" WHERE activity_id='ACTDB1' AND title IN ('Update','Latest')`);
  await pool.query(`INSERT INTO "ActivityAnnouncement" (activity_id,author_user_id,title,body,published_at) VALUES ('ACTDB1','manager-db','Update','Meet in B201',now()-interval '1 hour'),('ACTDB1','manager-db','Latest','Join the meeting',now())`);
  const date=(await pool.query<{date:string}>(`SELECT to_char(starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS date FROM "ActivitySchedule" WHERE activity_id='ACTDB1' LIMIT 1`)).rows[0]!.date;
  const repo=new ActivityDiscoveryRepository(pool);
  const registrationsBefore=(await pool.query(`SELECT count(*)::int AS n FROM "Registration" WHERE activity_id='ACTDB1'`)).rows[0].n;
   const found=await repo.list('student-db',{q:'ngay hoi tinh nguyen',facultyId:'F1',date,location:'Main campus',topic:['a'],registrationStatus:['open']});
   assert.deepEqual(found.map(a=>a.id),['ACTDB1']);
   assert.deepEqual((await repo.list('student-db',{q:'NGAY HOI TINH NGUYEN'})).map(a=>a.id),['ACTDB1']);
   assert.deepEqual((await repo.list('student-db',{q:'B201'})).map(a=>a.id),['ACTDB1']);
   assert.deepEqual((await repo.list('student-db',{location:'main campus'})).map(a=>a.id),['ACTDB1']);
   assert.deepEqual(await repo.list('student-db',{q:'%'}),[]);
  assert.deepEqual(await repo.list('student-db',{q:'ngay hoi tinh nguyen',facultyId:'F2'}),[]);
  assert.equal(found[0]!.score,null);
  assert.deepEqual(await repo.list('student-db',{q:'ngay hoi tinh nguyen',scoreCriterionId:['99']}),[]);
  await assert.rejects(repo.list('student-db',{facultyId:'UNKNOWN'}),{field:'facultyId'});
  await assert.rejects(repo.list('student-db',{scoreCriterionId:['999']}),{field:'scoreCriterionId'});
  const detail=await repo.get('student-db','ACTDB1');
  assert.ok(detail?.sessions.some(s=>s.accessMode==='hybrid'));
  assert.ok(detail?.sessions.some(s=>s.accessMode==='online'&&s.accessLink==='https://example.edu/live'));
  assert.equal(detail?.announcements[0]?.title,'Latest');
  assert.deepEqual(detail?.eligibleEnrollmentYears,[2023,2024,2025,2026]);
  await pool.query(`INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,scoring_semester_id,capacity,registration_opens_at,registration_closes_at,status,created_by_user_id) SELECT 'ACTNOSCORE',organization_id,'No score activity',category_id,semester_id,scoring_semester_id,10,now()-interval '1 day',now()+interval '7 days','published',created_by_user_id FROM "Activity" WHERE activity_id='ACTDB1' ON CONFLICT (activity_id) DO NOTHING`);
  const absent=await repo.get('student-db','ACTNOSCORE');assert.equal(absent?.score,null);assert.deepEqual(absent?.announcements,[]);
  await repo.setFollow('student-db','ACTDB1',true);await repo.setFollow('student-db','ACTDB1',true);
  assert.deepEqual(await repo.followerIds('ACTDB1'),['student-db']);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "ActivityFollow" WHERE activity_id='ACTDB1' AND user_id='student-db'`)).rows[0].n,1);
  await repo.setFollow('student-db','ACTDB1',false);assert.deepEqual(await repo.followerIds('ACTDB1'),[]);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "Registration" WHERE activity_id='ACTDB1'`)).rows[0].n,registrationsBefore);
  await assert.rejects(pool.query(`UPDATE "ActivitySchedule" SET access_mode='invalid' WHERE activity_id='ACTDB1'`),{code:'23514'});
 }finally{await pool.end();}
});

test('The default catalog keeps full and closed activities and lists the nearest upcoming one first',{skip:!url},async()=>{
 const pool=new Pool({connectionString:url});
 const client=await pool.connect();
 try{
  await seedDiscoveryFixture(pool);
  await client.query('BEGIN');
  const add=async(id:string,startDays:number|null,closeDays:number,capacity:number|null)=>{
   await client.query(`INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,scoring_semester_id,capacity,registration_opens_at,registration_closes_at,status,created_by_user_id)
     SELECT $1,organization_id,'Thứ tự '||$1,category_id,semester_id,scoring_semester_id,$2::int,now()-interval '90 days',now()+$3::int*interval '1 day','published',created_by_user_id FROM "Activity" WHERE activity_id='ACTDB1'`,[id,capacity,closeDays]);
   if(startDays!==null)await client.query(`INSERT INTO "ActivitySchedule" (activity_id,starts_at,ends_at,location,access_mode) VALUES ($1,now()+$2::int*interval '1 day',now()+$2::int*interval '1 day'+interval '2 hours','Main campus','offline')`,[id,startDays]);
  };
  await add('ORDER_PAST_OLD',-40,-50,10);
  await add('ORDER_PAST_NEW',-5,-10,10);
  await add('ORDER_UNDATED',null,5,10);
  await add('ORDER_LATER',20,10,10);
  await add('ORDER_CLOSED',3,-1,10);
  await add('ORDER_FULL',6,2,1);
  await client.query(`INSERT INTO "Registration" (activity_id,user_id,status,attempt_number,registered_at,confirmed_at) VALUES ('ORDER_FULL','student-http','confirmed',1,now(),now())`);
  const repo=new ActivityDiscoveryRepository(client as unknown as Pool);
  const rows=await repo.list('student-db',{q:'thu tu order_'});
  assert.deepEqual(rows.map(a=>a.id),['ORDER_CLOSED','ORDER_FULL','ORDER_LATER','ORDER_UNDATED','ORDER_PAST_NEW','ORDER_PAST_OLD']);
  assert.equal(rows.find(a=>a.id==='ORDER_CLOSED')?.registrationState,'closed');
  assert.equal(rows.find(a=>a.id==='ORDER_FULL')?.registrationState,'full');
  const paged=[...await repo.list('student-db',{q:'thu tu order_'},undefined,{offset:0,limit:3}),...await repo.list('student-db',{q:'thu tu order_'},undefined,{offset:3,limit:3})];
  assert.deepEqual(paged.map(a=>a.id),rows.map(a=>a.id));
 }finally{await client.query('ROLLBACK').catch(()=>{});client.release();await pool.end();}
});

test('Group 11 alignment migrates populated legacy values and is safe to rerun',{skip:!migrationTestUrl},async()=>{
 const pool=new Pool({connectionString:migrationTestUrl});
 const suffix=Date.now().toString();
 const activityId=`MIGRATION_${suffix}`;
 let organizationId:number|undefined;let semesterId:number|undefined;let userId=`migration-user-${suffix}`;
 try{
  await seedDiscoveryCategory(pool);
  const category=(await pool.query<{category_id:number}>(`SELECT category_id FROM "ActivityCategory" WHERE name='Community Service'`)).rows[0];
  assert.ok(category,'isolated baseline must seed Community Service category');
  organizationId=(await pool.query<{organization_id:number}>(`INSERT INTO "Organization"(name,type) VALUES($1,'club') RETURNING organization_id`,[`Migration fixture ${suffix}`])).rows[0]!.organization_id;
  semesterId=(await pool.query<{semester_id:number}>(`SELECT COALESCE(max(semester_id),0)+1 AS semester_id FROM "Semester"`)).rows[0]!.semester_id;
  await pool.query(`INSERT INTO "Semester"(semester_id,quarter_academic_year,starts_at,ends_at) VALUES($1,$2,'2026-09-01','2027-01-15')`,[semesterId,`M${String(semesterId).padStart(5,'0')}`]);
  await pool.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active) VALUES($1,$2,'migration-fixture-hash','Migration Fixture',true)`,[userId,`${userId}@example.invalid`]);
  await pool.query(`INSERT INTO "Activity"(activity_id,organization_id,title,category_id,semester_id,capacity,registration_opens_at,registration_closes_at,status,created_by_user_id)
    VALUES($1,$2,'Legacy migration fixture',$3,$4,12,now()-interval '1 day',now()+interval '7 days','published',$5)`,[activityId,organizationId,category.category_id,semesterId,userId]);
  await pool.query(`ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS format TEXT, ADD COLUMN IF NOT EXISTS campus TEXT, ADD COLUMN IF NOT EXISTS room TEXT, ADD COLUMN IF NOT EXISTS online_access_url TEXT`);
  const scheduleId=(await pool.query<{schedule_id:string}>(`INSERT INTO "ActivitySchedule"(activity_id,starts_at,ends_at,location,format,campus,room,online_access_url,capacity)
    VALUES($1,now()+interval '8 days',now()+interval '8 days 2 hours','Original venue','offline',NULL,NULL,NULL,NULL) RETURNING schedule_id::text`,[activityId])).rows[0]!.schedule_id;
  await pool.query(`ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS eligible_year_from INT, ADD COLUMN IF NOT EXISTS eligible_year_through INT, ADD COLUMN IF NOT EXISTS min_sessions_required INT`);
  await pool.query(`ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS activity_topic_check`);
  await pool.query(`UPDATE "Activity" SET topic='A',eligible_year_from=2023,eligible_year_through=2025,min_sessions_required=2 WHERE activity_id=$1`,[activityId]);
  await pool.query(`ALTER TABLE "ActivitySchedule" ALTER COLUMN location DROP NOT NULL`);
  const hasCanonicalAccess=(await pool.query(`SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ActivitySchedule' AND column_name='access_mode') AS value`)).rows[0].value;
  if(hasCanonicalAccess){
   await pool.query(`UPDATE "ActivitySchedule" SET format='hybrid',access_mode='offline',access_link=NULL,location=NULL,campus='Linh Trung',room='B201',online_access_url='https://example.invalid/meeting' WHERE schedule_id=$1`,[scheduleId]);
  }else{
   await pool.query(`UPDATE "ActivitySchedule" SET format='hybrid',location=NULL,campus='Linh Trung',room='B201',online_access_url='https://example.invalid/meeting' WHERE schedule_id=$1`,[scheduleId]);
  }

  const alignment=await readFile(new URL('../../../supabase/migrations/20261202103200_activity_discovery_group11_alignment.sql',import.meta.url),'utf8');
  const access=await readFile(new URL('../../../supabase/migrations/20261202103300_activity_eligible_year_runtime_access.sql',import.meta.url),'utf8');
  await pool.query(alignment);
  await pool.query(access);
  await pool.query(alignment);

  const converted=(await pool.query<any>(`SELECT a.topic,a.min_attended_sessions,a.capacity,a.scoring_semester_id,a.semester_id,
    (SELECT array_agg(enrollment_year ORDER BY enrollment_year) FROM "ActivityEligibleYear" WHERE activity_id=a.activity_id) AS years,
    s.location,s.access_mode,s.access_link
    FROM "Activity" a JOIN "ActivitySchedule" s USING(activity_id) WHERE a.activity_id=$1`,[activityId])).rows[0];
  assert.deepEqual([converted.topic,converted.min_attended_sessions,converted.years,converted.access_mode,converted.access_link,converted.location],
    ['a',2,[2023,2024,2025],'hybrid','https://example.invalid/meeting','Linh Trung, B201']);
  assert.equal(converted.scoring_semester_id,converted.semester_id);
  await pool.query(`UPDATE "Activity" SET capacity=NULL WHERE activity_id=$1`,[activityId]);
  assert.equal((await pool.query(`SELECT capacity FROM "Activity" WHERE activity_id=$1`,[activityId])).rows[0].capacity,null);
  await pool.query(`INSERT INTO "ActivitySchedule"(activity_id,starts_at,ends_at,location,access_mode,access_link) VALUES($1,now()+interval '9 days',now()+interval '9 days 2 hours',NULL,'online','https://example.invalid/online-only')`,[activityId]);
  assert.equal((await pool.query(`SELECT location FROM "ActivitySchedule" WHERE activity_id=$1 AND access_mode='online'`,[activityId])).rows[0].location,null);
  const legacyColumns=(await pool.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND ((table_name='Activity' AND column_name IN ('eligible_year_from','eligible_year_through','min_sessions_required')) OR (table_name='ActivitySchedule' AND column_name IN ('format','campus','room','online_access_url')))`)).rows[0].n;
  assert.equal(legacyColumns,0);
  assert.equal((await pool.query(`SELECT relrowsecurity FROM pg_class WHERE oid='public."ActivityEligibleYear"'::regclass`)).rows[0].relrowsecurity,true);
  assert.equal((await pool.query(`SELECT has_table_privilege('app_runtime','public."ActivityEligibleYear"','SELECT') AS allowed`)).rows[0].allowed,true);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM pg_policies WHERE schemaname='public' AND tablename='ActivityEligibleYear' AND policyname='app_runtime_full_access'`)).rows[0].n,1);
  await pool.query(`INSERT INTO "Faculty"(faculty_id,code,name) VALUES('MIGRATION_TEST_F','MIG_TEST_F','Migration test faculty') ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO "Student"(user_id,faculty_id,enrollment_year) VALUES($1,'MIGRATION_TEST_F',2024)`,[userId]);
  await pool.query(`INSERT INTO "ActivityFollow"(user_id,activity_id) VALUES($1,$2)`,[userId,activityId]);
  // Note: AuditLog uses legacy lowercase ('activity','publish') here; ManagerActivityRepository writes ('Activity','activity.publish').
  await pool.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason) VALUES($1,'activity',$2,'publish','Migration regression fixture')`,[userId,activityId]);
  await pool.query(`UPDATE "Activity" SET status='cancelled' WHERE activity_id=$1`,[activityId]);
  const repository=new ActivityDiscoveryRepository(pool);
  const service=new ActivityDiscoveryService(repository);
  const cancelled=await repository.get(userId,activityId);
  assert.equal(cancelled?.activityStatus,'cancelled');
  assert.equal(cancelled?.isFollowed,true);
  assert.deepEqual((await repository.listFollowed(userId)).map(item=>item.id),[activityId]);
  // Note: current dev repository derives registrationState solely from dates/capacity, so service.follow falls through to 'not_found' (see docs/tests/fg05-activity-discovery.md).
  assert.equal(await service.follow('student-without-follow',activityId),'not_found');
  assert.deepEqual((await repository.listFollowed(userId)).map(item=>item.id),[activityId]);
  await repository.setFollow(userId,activityId,false);
  assert.deepEqual(await repository.listFollowed(userId),[]);
 }finally{
  if(organizationId!==undefined){
   await pool.query(`DELETE FROM "ActivityEligibleYear" WHERE activity_id=$1`,[activityId]).catch(()=>{});
   await pool.query(`DELETE FROM "ActivityFollow" WHERE activity_id=$1`,[activityId]).catch(()=>{});
   await pool.query(`DELETE FROM "AuditLog" WHERE entity_type='activity' AND entity_id=$1`,[activityId]).catch(()=>{});
   await pool.query(`DELETE FROM "ActivitySchedule" WHERE activity_id=$1`,[activityId]).catch(()=>{});
   await pool.query(`DELETE FROM "Activity" WHERE activity_id=$1`,[activityId]).catch(()=>{});
   await pool.query(`DELETE FROM "Organization" WHERE organization_id=$1`,[organizationId]).catch(()=>{});
  }
  await pool.query(`DELETE FROM "Student" WHERE user_id=$1`,[userId]).catch(()=>{});
  if(semesterId!==undefined) await pool.query(`DELETE FROM "Semester" WHERE semester_id=$1`,[semesterId]).catch(()=>{});
  await pool.query(`DELETE FROM "User" WHERE user_id=$1`,[userId]).catch(()=>{});
  await pool.end();
 }
});
