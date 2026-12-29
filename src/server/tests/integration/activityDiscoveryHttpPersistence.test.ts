import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import type {AddressInfo} from 'node:net';
import {seedDiscoveryFixture} from '../helpers/discoveryPostgres.ts';
const url=process.env.DISCOVERY_TEST_DATABASE_URL;
test('HTTP routes reach PostgreSQL catalog, shared detail and Follow without registration writes',{skip:!url},async()=>{
 process.env.JWT_SECRET='discovery-pg-http-secret';
 const jwt=(await import('jsonwebtoken')).default;
 const {createApp}=await import('../../src/app.ts');
 const {ActivityDiscoveryRepository}=await import('../../src/repositories/ActivityDiscoveryRepository.ts');
 const {FakeRegistrationStore,fakeActivity}=await import('../helpers/registrationFakes.ts');
 const {FakeIdentityStore,FakeSettingsSource,FakeRequestLogStore}=await import('../helpers/fakes.ts');
 const pool=new Pool({connectionString:url});
 let server:ReturnType<ReturnType<typeof createApp>['listen']>|undefined;
 try{
  await seedDiscoveryFixture(pool);
  await pool.query(`INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('student-http','F1',2024) ON CONFLICT DO NOTHING`);
  const before=(await pool.query(`SELECT count(*)::int AS n FROM "Registration" WHERE activity_id='ACTDB1'`)).rows[0].n;
  const registrationStore=new FakeRegistrationStore([fakeActivity({id:'ACTDB1',title:'Database activity',registrationOpensAt:new Date(Date.now()-86400000),registrationClosesAt:new Date(Date.now()+7*86400000)})]);
  const identityStore=new FakeIdentityStore({
   'student-http':{roles:['student'],permissions:['activity.discovery.read','registration.create']},
   'manager-http':{roles:['manager'],permissions:['activity.discovery.read']}
  },true);
  const app=createApp({llmClient:{generate:async()=>({text:''})} as any,identityStore,settingsSource:new FakeSettingsSource(),requestLogStore:new FakeRequestLogStore(),registrationStore,activityDiscoveryStore:new ActivityDiscoveryRepository(pool),quiet:true});
  server=app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server!.once('listening',resolve));
  const base=`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const call=async(method:string,path:string,sub:string)=>{const response=await fetch(base+path,{method,headers:{Authorization:`Bearer ${jwt.sign({sub},'discovery-pg-http-secret')}`}});return {status:response.status,data:(await response.json() as any).payload?.data};};
  const catalog=await call('GET','/activities','manager-http');
  assert.equal(catalog.status,200);assert.ok(catalog.data.items.some((a:any)=>a.id==='ACTDB1'));
  const invalid=await call('GET','/activities?facultyId=UNKNOWN','student-http');assert.equal(invalid.status,400);assert.equal(invalid.data.details[0].field,'facultyId');
  const detail=await call('GET','/activities/ACTDB1','student-http');
  assert.equal(detail.status,200);assert.ok(detail.data.semester);assert.ok(Array.isArray(detail.data.announcements));
  assert.equal((await call('POST','/activities/ACTDB1/follow','student-http')).status,200);
  assert.equal((await call('GET','/activities/ACTDB1','student-http')).data.isFollowed,true);
  assert.ok((await call('GET','/activities/me/followed','student-http')).data.some((a:any)=>a.id==='ACTDB1'));
  assert.equal((await call('POST','/activities/ACTDB1/follow','manager-http')).status,403);
  assert.equal((await call('DELETE','/activities/ACTDB1/follow','student-http')).status,200);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "Registration" WHERE activity_id='ACTDB1'`)).rows[0].n,before);
 }finally{if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));await pool.end();}
});
