import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {ActivityDiscoveryRepository} from '../../src/repositories/ActivityDiscoveryRepository.ts';
import {ActivityDiscoveryService} from '../../src/services/ActivityDiscoveryService.ts';
const url=process.env.DISCOVERY_TEST_DATABASE_URL;
test('UC-17 event handoff selects only current followers once',{skip:!url},async()=>{
 const pool=new Pool({connectionString:url});
 try{
  await pool.query(`INSERT INTO "Student" (user_id,faculty_id) VALUES ('student-follow','F1') ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,capacity,registration_opens_at,registration_closes_at,status) SELECT 'ACTFOLLOW',organization_id,'Follower event',category_id,semester_id,10,now()-interval '1 day',now()+interval '7 days','published' FROM "Activity" WHERE activity_id='ACTDB1' ON CONFLICT (activity_id) DO NOTHING`);
  const repo=new ActivityDiscoveryRepository(pool);const service=new ActivityDiscoveryService(repo);
  await repo.setFollow('student-db','ACTFOLLOW',true);await repo.setFollow('student-follow','ACTFOLLOW',true);
  await repo.setFollow('student-follow','ACTFOLLOW',false);
  assert.deepEqual(await service.followerIds('ACTFOLLOW'),['student-db']);
  await repo.setFollow('student-db','ACTFOLLOW',true);
  assert.deepEqual(await service.followerIds('ACTFOLLOW'),['student-db']);
 }finally{await pool.end();}
});
