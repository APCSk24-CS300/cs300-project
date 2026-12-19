// D4 local synthetic demo population. Place in docs/fixtures/seed-handbook-demo.mjs.
// Node 20+, Docker Desktop, running HandbookDemo backend. Never run against shared DB.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const args=process.argv.slice(2);
assert.ok(args.length===1&&['--apply','--check'].includes(args[0]),'Use --check or --apply');
const apply=args[0]==='--apply';
const C='myhcmus-f7-f10-d35-demo-db-1', KEY='hcmus-1028-2020-handbook-v1', REV='training-policy-config-v1', TERM='20261', PRIOR=20252;
const docker=(a,opts={})=>execFileSync('docker',a,{encoding:'utf8',timeout:60000,maxBuffer:32*1024*1024,...opts}).trim();
assert.ok(!process.env.DOCKER_HOST&&!process.env.DOCKER_CONTEXT,'Do not override the local Docker context');
assert.match(docker(['context','inspect','--format','{{.Endpoints.docker.Host}}']),/^(npipe:|unix:)/);
const [target]=JSON.parse(docker(['inspect',C]));
assert.ok(target.State.Running);assert.equal(target.Config.Labels['com.docker.compose.project'],'myhcmus-f7-f10-d35-demo');
assert.deepEqual(target.HostConfig.PortBindings,{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'15436'}]});
assert.equal(target.Mounts.find(m=>m.Destination==='/var/lib/postgresql')?.Name,'myhcmus-f7-f10-d35-demo_postgres');
const psql=['exec','-e','PGCLIENTENCODING=UTF8','-e','PGOPTIONS=-c default_transaction_read_only=on',C,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres','-d','myHCMUS'];
const sql=q=>docker([...psql,'-c',q]);
const rows=q=>JSON.parse(sql(`SELECT coalesce(json_agg(t),'[]'::json) FROM (${q}) t`));
const lit=x=>x==null?'NULL':"'"+String(x).replaceAll("'","''")+"'";
const js=x=>`convert_from(decode('${Buffer.from(JSON.stringify(x),'utf8').toString('hex')}','hex'),'UTF8')::jsonb`;
assert.equal(sql(`SELECT system_identifier,(SELECT count(*) FROM schema_migrations),(SELECT origin FROM numbered_migration_plans WHERE version='d3.2-v5' AND completed_at IS NOT NULL) FROM pg_control_system()`),'7718719823717224491|51|fresh','Wrong DB cluster or migration release');
assert.equal(sql(`SELECT count(*) FROM "SemesterTrainingPolicy" p JOIN "Semester" s USING(semester_id) WHERE semester_id=20261 AND policy_key='${KEY}' AND interpretation_revision='${REV}' AND initialized_current AND (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN s.starts_at AND s.ends_at`),'1','Wrong policy or current term');
const root=new URL('../../',import.meta.url);
const load=n=>JSON.parse(readFileSync(new URL('src/db/datasets/'+n,root),'utf8').replace(/^\uFEFF/,''));
const A=load('demo-academic-dataset-draft.json'), B=load('demo-business-dataset-draft.json'), O=load('hcmus-organizations.json');
assert.equal(A.students.length,50);assert.equal(A.semester_faculty_memberships.length,80);assert.equal(B.activities.length,60);assert.equal(B.managers.length,11);assert.equal(O.faculties.length,10);
const ids=new Set(A.students.map(s=>s.user_id)); assert.equal(ids.size,50);
for(const f of O.faculties) assert.deepEqual(A.students.filter(s=>s.faculty_id===f.faculty_id).map(s=>s.enrollment_year).sort(),[2022,2023,2024,2025,2026]);
const current=A.semester_faculty_memberships.filter(r=>r.semester_id===20261), prior=A.semester_faculty_memberships.filter(r=>r.semester_id===PRIOR);
assert.equal(current.length,40);assert.equal(prior.length,40);
const knownUsers=new Set([...ids,...B.managers.map(m=>m.user_id),'SEED-ADMIN']);
assert.ok(rows('SELECT user_id FROM "User"').every(u=>knownUsers.has(u.user_id)),'Unexpected users: refuse to augment non-fixture data');
const e=readFileSync(new URL('src/server/.env.d35-handbook',root),'utf8');
for(const [k,v] of Object.entries({DB_HOST:'127.0.0.1',DB_PORT:'15436',DB_NAME:'myHCMUS',DB_USER:'app_runtime',PORT:'18086'})) assert.ok(e.split(/\r?\n/).includes(k+'='+v),'Wrong launcher setting '+k);
const base='http://127.0.0.1:18086/api/v1';
async function api(path,{token,method='GET',body,headers={}}={}){
 const r=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{...headers,...(token?{authorization:'Bearer '+token}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const j=await r.json().catch(()=>null);if(!r.ok||!j||j.success===false)throw Error(`${method} ${path}: HTTP ${r.status} (${j?.error?.code??j?.code??'failure'})`);return {data:j.data??j.payload?.data??j,etag:r.headers.get('etag')};
}
const passwords=process.env.D35_DEMO_PASSWORD; assert.ok(passwords,'Set D35_DEMO_PASSWORD to existing local seed password');
const tokenCache=new Map();
async function login(id){if(tokenCache.has(id))return tokenCache.get(id); const email=sql(`SELECT email FROM "User" WHERE user_id=${lit(id)}`);assert.ok(email);const {data}=await api('/auth/login',{method:'POST',body:{email,password:id==='SEED-ADMIN'?(process.env.D35_ADMIN_PASSWORD||passwords):passwords}});const t=data.token??data.accessToken;assert.ok(t);assert.equal(JSON.parse(Buffer.from(t.split('.')[1],'base64url')).sub,id);tokenCache.set(id,t);return t;}
const admin=await login('SEED-ADMIN'), mcs=await login('SEED-MANAGER'), s3=await login('SEED-STUDENT-3');
const {data:summary}=await api('/training-scores/me/current-policy-summary',{token:s3});assert.equal(String(summary.semesterId),TERM);assert.equal(summary.policyKey,KEY);
console.log('Preflight OK: isolated HandbookDemo, current handbook policy, authenticated API.');
if(!apply){console.log('Check only: no demo population writes.');process.exit(0);}
// Private local backup before applying. Do not commit or share it.
assert.ok(process.env.LOCALAPPDATA,'Windows LOCALAPPDATA is required for private backup');
const backupDir=join(process.env.LOCALAPPDATA,'myHCMUS-D4-backups');mkdirSync(backupDir,{recursive:true});
const backup=join(backupDir,'before-seed-'+new Date().toISOString().replaceAll(':','-')+'.dump');
const dump=execFileSync('docker',['exec',C,'pg_dump','-U','postgres','-d','myHCMUS','-Fc'],{timeout:120000,maxBuffer:256*1024*1024});assert.equal(dump.subarray(0,5).toString(),'PGDMP');writeFileSync(backup,dump,{flag:'wx'});console.log('Private backup: '+backup);
// Stage synthetic foundation rows only. Existing identities and existing activities never overwritten.
const students=A.students.map(s=>({...s,major_id:s.major_id??(s.faculty_id==='SEED-FAC-MCS'?'SEED-MAJ-CS':s.faculty_id==='SEED-FAC-IT'?'SEED-MAJ-SE':null)}));
const managers=B.managers.map(m=>({...m,email:m.user_id==='SEED-MANAGER'?'manager@example.com':m.user_id.toLowerCase()+'@example.com',full_name:'Demo Manager '+m.user_id.replace('SEED-MANAGER-','')}));
const script=`\\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s';
DO $guard$ BEGIN
 IF current_database()<>'myHCMUS' OR (SELECT system_identifier::text FROM pg_control_system())<>'7718719823717224491' OR (SELECT count(*) FROM schema_migrations)<>51 OR NOT EXISTS(SELECT 1 FROM numbered_migration_plans WHERE version='d3.2-v5' AND origin='fresh' AND completed_at IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM "SemesterTrainingPolicy" WHERE semester_id=20261 AND policy_key='${KEY}' AND initialized_current) THEN RAISE EXCEPTION 'Wrong demo database'; END IF;
END $guard$;
CREATE TEMP TABLE d4_students ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(${js(students)}) AS x(user_id text,email text,full_name text,faculty_id text,major_id text,enrollment_year int);
CREATE TEMP TABLE d4_managers ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(${js(managers)}) AS x(user_id text,email text,full_name text);
CREATE TEMP TABLE d4_faculties ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(${js(O.faculties)}) AS x(faculty_id text,code text,name text);
CREATE TEMP TABLE d4_departments ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(${js(O.departments)}) AS x(department_id text,code text,name text);
CREATE TEMP TABLE d4_clubs ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(${js(O.clubs)}) AS x(club_id text,code text,name text);
INSERT INTO "Faculty"(faculty_id,code,name) SELECT faculty_id,code,name FROM d4_faculties ON CONFLICT DO NOTHING;
INSERT INTO "Department"(department_id,code,name) SELECT department_id,code,name FROM d4_departments ON CONFLICT DO NOTHING;
INSERT INTO "Club"(club_id,code,name) SELECT club_id,code,name FROM d4_clubs ON CONFLICT DO NOTHING;
DO $checks$ BEGIN
 IF EXISTS(SELECT 1 FROM d4_faculties f LEFT JOIN "Faculty" d USING(faculty_id,code) WHERE d.faculty_id IS NULL) OR EXISTS(SELECT 1 FROM d4_departments f LEFT JOIN "Department" d USING(department_id,code) WHERE d.department_id IS NULL) OR EXISTS(SELECT 1 FROM d4_clubs f LEFT JOIN "Club" d USING(club_id,code) WHERE d.club_id IS NULL) THEN RAISE EXCEPTION 'Lookup identifiers conflict'; END IF;
 IF EXISTS(SELECT 1 FROM d4_students x JOIN "Student" s USING(user_id) WHERE s.faculty_id IS DISTINCT FROM x.faculty_id OR s.enrollment_year IS DISTINCT FROM x.enrollment_year OR s.major_id IS DISTINCT FROM x.major_id) THEN RAISE EXCEPTION 'Existing academic identity differs'; END IF;
 IF EXISTS(SELECT 1 FROM d4_students x JOIN "User" u USING(user_id) WHERE u.email IS DISTINCT FROM x.email) OR EXISTS(SELECT 1 FROM d4_managers x JOIN "User" u USING(user_id) WHERE u.email IS DISTINCT FROM x.email) THEN RAISE EXCEPTION 'Existing email differs'; END IF;
END $checks$;
CREATE TEMP TABLE d4_new_users ON COMMIT DROP AS
 SELECT s.user_id,s.email,s.full_name,'student'::text AS role,'SEED-STUDENT-1'::text AS template FROM d4_students s WHERE NOT EXISTS(SELECT 1 FROM "User" u WHERE u.user_id=s.user_id)
 UNION ALL SELECT m.user_id,m.email,m.full_name,'manager','SEED-MANAGER' FROM d4_managers m WHERE NOT EXISTS(SELECT 1 FROM "User" u WHERE u.user_id=m.user_id);
INSERT INTO "User"(user_id,email,full_name,password_hash,is_active,created_at)
 SELECT n.user_id,n.email,n.full_name,t.password_hash,true,now() FROM d4_new_users n JOIN "User" t ON t.user_id=n.template;
INSERT INTO "Student"(user_id,faculty_id,major_id,enrollment_year) SELECT s.user_id,s.faculty_id,s.major_id,s.enrollment_year FROM d4_students s JOIN d4_new_users n USING(user_id);
INSERT INTO "Manager"(user_id,position_title) SELECT m.user_id,'Synthetic Demo Manager' FROM d4_managers m JOIN d4_new_users n USING(user_id);
INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id) SELECT n.user_id,r.role_id,'SEED-ADMIN' FROM d4_new_users n JOIN "Role" r ON r.code=n.role;
INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
 SELECT n.user_id,p.permission_id,'SEED-ADMIN' FROM d4_new_users n JOIN "Role" r ON r.code=n.role JOIN "UserPermission" p ON p.user_id=n.template JOIN "Permission" perm USING(permission_id) JOIN "RoleAllowedPermission" a ON a.role_id=r.role_id AND a.permission_code=perm.code ON CONFLICT DO NOTHING;
-- Existing demo office membership is copied only for new synthetic managers. Faculty grants are separate audited API calls below.
INSERT INTO "OrganizationMember"(organization_id,user_id,responsibility,starts_at,scope_level)
 SELECT o.organization_id,n.user_id,'Synthetic demo CTSV member',now(),CASE WHEN n.user_id='SEED-MANAGER-OFFICE' THEN o.scope_level ELSE NULL END
 FROM d4_new_users n CROSS JOIN "OrganizationMember" o JOIN "Organization" org USING(organization_id)
 WHERE n.role='manager' AND o.user_id='SEED-MANAGER' AND o.ends_at IS NULL AND org.type='student_affairs_office' AND org.is_active;
INSERT INTO "UserInterest"(user_id,category_id) SELECT n.user_id,c.category_id FROM d4_new_users n CROSS JOIN "ActivityCategory" c WHERE n.role='student' AND c.name IN ('Academic Workshop','Community Service') ON CONFLICT DO NOTHING;
-- Provisional calendar label follows the existing Q3YYYY convention; no current-term setting change.
INSERT INTO "Semester"(semester_id,quarter_academic_year,starts_at,ends_at) VALUES(20252,'Q12026','2026-02-01','2026-06-30') ON CONFLICT DO NOTHING;
DO $checks$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM "Semester" WHERE semester_id=20252 AND starts_at='2026-02-01' AND ends_at='2026-06-30') THEN RAISE EXCEPTION 'Prior term conflict'; END IF;
 IF (SELECT count(*) FROM "Student" s JOIN d4_students d USING(user_id))<>50 OR (SELECT count(*) FROM "Manager" m JOIN d4_managers d USING(user_id))<>11 THEN RAISE EXCEPTION 'Missing profiles'; END IF;
END $checks$;
-- Create missing Activity proposals as synthetic demo rows. No awards or policy publication here.
CREATE TEMP TABLE d4_activity ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(${js(B.activities)}) AS x(activity_id text,title text,source_category text,source_organization text,semester_id int,scoring_semester_id int,status_target text,registration_opens_at timestamptz,registration_closes_at timestamptz,capacity int,waitlist_enabled boolean,access_mode text,sessions jsonb);
CREATE TEMP TABLE d4_new_activities ON COMMIT DROP AS SELECT * FROM d4_activity d WHERE NOT EXISTS(SELECT 1 FROM "Activity" a WHERE a.activity_id=d.activity_id);
DO $checks$ BEGIN
 IF EXISTS(SELECT 1 FROM d4_new_activities d WHERE (SELECT count(*) FROM "Organization" o WHERE o.name=d.source_organization AND o.is_active)<>1 OR (SELECT count(*) FROM "ActivityCategory" c WHERE c.name=d.source_category AND c.is_active)<>1) THEN RAISE EXCEPTION 'Unresolved activity organizer/category'; END IF;
END $checks$;
INSERT INTO "Activity"(activity_id,organization_id,title,description,category_id,semester_id,scoring_semester_id,capacity,registration_opens_at,registration_closes_at,status,created_by_user_id,topic,waitlist_enabled,min_attended_sessions,attendance_rule)
 SELECT d.activity_id,o.organization_id,d.title,'[D4 SYNTHETIC DEMO] Simulated activity; no official participation or score is implied.',c.category_id,d.semester_id,d.scoring_semester_id,d.capacity,d.registration_opens_at,d.registration_closes_at,d.status_target,'SEED-MANAGER','neither',d.waitlist_enabled,greatest(1,(SELECT count(*)::int FROM jsonb_array_elements(d.sessions) j WHERE (j->>'mandatory')::boolean)), 'Attend required sessions.'
 FROM d4_new_activities d JOIN "Organization" o ON o.name=d.source_organization AND o.is_active JOIN "ActivityCategory" c ON c.name=d.source_category AND c.is_active;
INSERT INTO "ActivitySchedule"(activity_id,starts_at,ends_at,location,access_mode,access_link,is_mandatory)
 SELECT d.activity_id,(s->>'starts_at')::timestamptz,(s->>'ends_at')::timestamptz,'Synthetic HCMUS demo room',d.access_mode,CASE WHEN d.access_mode IN ('online','hybrid') THEN 'https://example.invalid/d4-demo' END, (s->>'mandatory')::boolean FROM d4_new_activities d CROSS JOIN LATERAL jsonb_array_elements(d.sessions) s;
INSERT INTO "ActivityManage"(activity_id,user_id) SELECT activity_id,'SEED-MANAGER' FROM d4_new_activities;
DO $checks$ BEGIN IF (SELECT count(*) FROM "Activity" a JOIN d4_activity d USING(activity_id))<>60 THEN RAISE EXCEPTION 'Missing planned activities'; END IF; END $checks$;
COMMIT;
`;
// psql via stdin avoids Windows command-line size/Unicode quoting issues.
docker(['exec','-i','-e','PGCLIENTENCODING=UTF8',C,'psql','-Xq','-v','ON_ERROR_STOP=1','-U','postgres','-d','myHCMUS'],{input:script,timeout:120000});
console.log('Foundation transaction committed: 50 students, 11 managers, 2 terms, 60 planned activities (existing D35 fixture preserved).');
const failures=[];
async function step(name,fn){try{await fn();console.log('OK '+name);}catch(err){console.log('BLOCKER '+name+': '+err.message);failures.push(name);}}
const auth='/admin/training-authority';
for(const m of B.managers){for(const faculty of m.faculty_scope_ids){await step('authority '+m.user_id,async()=>{const old=rows(`SELECT revision,revoked_at FROM "ManagerFaculty" WHERE manager_user_id=${lit(m.user_id)} AND faculty_id=${lit(faculty)}`);if(old.length){assert.equal(old[0].revoked_at,null,'Revoked assignment preserved');return;} await api(auth+'/manager-faculties/'+m.user_id+'/'+faculty,{token:admin,method:'PUT',body:{action:'grant',reason:'D4 synthetic local faculty assignment',expectedRevision:0}});assert.equal(sql(`SELECT count(*) FROM "ManagerFaculty" WHERE manager_user_id=${lit(m.user_id)} AND faculty_id=${lit(faculty)} AND revoked_at IS NULL`),'1');});}}
// The current roster already has three rows. Certify per student, never bulk-certify graduates.
for(const r of current){await step('roster '+r.student_user_id,async()=>{const old=rows(`SELECT faculty_id FROM "StudentSemesterFaculty" WHERE semester_id=20261 AND student_user_id=${lit(r.student_user_id)}`);if(old.length){assert.equal(old[0].faculty_id,r.faculty_id);return;} await api(auth+'/semesters/20261/roster',{token:admin,method:'POST',body:{student:r.student_user_id,reason:'D4 synthetic current term roster'}});assert.equal(sql(`SELECT faculty_id FROM "StudentSemesterFaculty" WHERE semester_id=20261 AND student_user_id=${lit(r.student_user_id)}`),r.faculty_id);});}
// Current-term sample scores through UC22, leaving D35 and all previously reviewed records untouched.
const ep='/manager/training-score-evidence';
const facts={discipline:'none',disability:false,suspended:false,expelled:false,handbookStatus:null};
const gpa=(value,points)=>({groupKey:'gpa',value:{kind:'measurement',measurement:value},points});
const feedback={groupKey:'course-feedback',value:{kind:'measurement',measurement:0.8},points:5};
const rule=(groupKey,ruleKey,points)=>({groupKey,value:{kind:'rule',ruleKey},points});
const compliance=rule('2.1','2.1.compliance',15), train=rule('1.1','1.1.compliance',15), social=rule('3.7','3.7.no-social-evils',10), legal=rule('4.1','4.1.legal-compliance',10), blood=rule('4.2','4.2.blood-donation',10), deduction=rule('6.2','6.2.residence-failure',-15);
const profiles=[[gpa(8.5,10),compliance,feedback,deduction],[gpa(6.8,7),compliance,train,feedback],[gpa(8.5,10),compliance,train,feedback,legal],[gpa(9.2,15),compliance,train,feedback,legal,social],[gpa(9.2,15),compliance,train,feedback,legal,social,blood]];
for(let i=0;i<O.faculties.length;i++){
 const faculty=O.faculties[i].faculty_id, student=students.find(s=>s.faculty_id===faculty&&s.enrollment_year===2023).user_id, manager=B.managers.find(m=>m.faculty_scope_ids.includes(faculty)).user_id;
 await step('UC22 score '+student,async()=>{
  const token=await login(manager), scope={kind:'non_activity',facultyId:faculty,semesterId:TERM}, q=new URLSearchParams(scope), specs=profiles[i%profiles.length];
  const options=(await api(ep+'/options?'+q,{token})).data;assert.equal(options.policyKey,KEY);
  for(const spec of specs){const g=options.groups.find(g=>g.groupKey===spec.groupKey);assert.equal(g?.identity,'semester_assessment','Unsupported group '+spec.groupKey);if(spec.value.kind==='rule')assert.ok(g.rules.some(r=>r.ruleKey===spec.value.ruleKey&&Number(r.fixedPoints)===spec.points),'Unexpected rule '+spec.value.ruleKey);}
  const context=rows(`SELECT discipline,disability,suspended,expelled,handbook_status AS "handbookStatus" FROM "TrainingAssessmentContext" WHERE student_user_id=${lit(student)} AND semester_id=20261`);
  if(!context.length)await api(ep+'/assessment-context',{token,method:'POST',body:{scope,studentNumber:student,facts,reason:'D4 synthetic reviewed context',expectedVerifiedAt:null}});else assert.deepEqual(context,[facts]);
  const get=async()=>{const d=(await api(ep+'/records?'+q+'&studentNumber='+encodeURIComponent(student)+'&page=1&limit=50',{token})).data;assert.ok(d.pagination.totalPages<=1);return d.items;};
  const old=await get();const missing=specs.filter(s=>!old.some(r=>r.groupKey===s.groupKey));
  for(const r of old){const s=specs.find(x=>x.groupKey===r.groupKey);assert.ok(s&&r.state==='confirmed'&&Number(r.rawPoints)===s.points&&r.value?.kind===s.value.kind&&(s.value.kind==='rule'?r.value.ruleKey===s.value.ruleKey:r.value.measurement===s.value.measurement),'Existing evidence changed; no overwrite');}
  if(missing.length){const p=await api(ep+'/previews',{token,method:'POST',body:{scope,rows:missing.map(({groupKey,value})=>({studentNumber:student,groupKey,value,reason:'D4 synthetic reviewed evidence '+student+' / '+groupKey}))}});assert.equal(p.data.policyKey,KEY);assert.equal(p.data.items.length,missing.length);assert.ok(p.etag);for(const [j,item] of p.data.items.entries()){assert.equal(item.disposition,'ready',JSON.stringify(item.issues));assert.equal(Number(item.proposedPoints),missing[j].points);assert.ok(!item.issues.length);}const receipt=(await api(ep+'/previews/'+p.data.previewId+'/confirm',{token,method:'POST',headers:{'If-Match':p.etag,'Idempotency-Key':randomUUID()},body:{confirmedRowIds:p.data.items.map(x=>x.rowId),acknowledgeCorrectionsAndRevocations:false}})).data;assert.equal(receipt.items.length,missing.length);assert.ok(receipt.items.every(x=>['recorded','unchanged'].includes(x.disposition)));}
  const after=await get();assert.ok(specs.every(s=>after.some(r=>r.groupKey===s.groupKey&&r.state==='confirmed'&&Number(r.rawPoints)===s.points)));
  const sum=(await api('/training-scores/me/policy-summary?semesterId=20261',{token:await login(student)})).data;console.log('SCORE '+student+' '+JSON.stringify({total:sum.total,status:sum.status,classification:sum.classification,classificationStatus:sum.classificationStatus}));assert.equal(sum.total,specs.reduce((n,x)=>n+x.points,0));
 });
}
// Publish known fixed academic seminar for the new low-capacity current fixtures only; no title-only mapping elsewhere.
for(const id of ['MOCK-POLICY-EDGE-01','MOCK-POLICY-EDGE-02','MOCK-POLICY-EDGE-06'])await step('publish '+id,async()=>{
 const old=rows(`SELECT policy_key,mode,base_rule_key FROM "ActivityTrainingPolicy" WHERE activity_id=${lit(id)}`);if(old.length){assert.deepEqual(old,[{policy_key:KEY,mode:'required_numeric_base',base_rule_key:'1.9.seminar'}]);return;}
 const tuple=rows(`SELECT v.criterion_id::text AS "criterionId",v.policy_version_id::text AS "policyVersionId" FROM "ScoringPolicyVersion" v JOIN "ScoreCriterion" c USING(criterion_id) JOIN "Semester" s USING(semester_id) WHERE v.semester_id=20261 AND c.code='SEED-ACADEMIC' AND c.is_active AND v.weight=1 AND 5 BETWEEN v.min_points AND v.max_points AND greatest(v.activation_at,v.activated_at)<=(s.starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND isfinite(v.activation_at) AND isfinite(v.activated_at)`);assert.equal(tuple.length,1);
 await api('/manager/activities/'+id+'/training-policy',{token:mcs,method:'POST',body:{semesterId:TERM,policyKey:KEY,interpretationRevision:REV,mode:'required_numeric_base',ruleKey:'1.9.seminar',...tuple[0],publicationRef:'D4-'+id,reason:'Synthetic reviewed academic seminar fixture; verified attendance required'}});
 assert.equal(sql(`SELECT count(*) FROM "ActivityTrainingPolicy" WHERE activity_id=${lit(id)} AND policy_key=${lit(KEY)} AND base_rule_key='1.9.seminar'`),'1');
});
// Make a few live registrations through the normal API, only in the new seminar fixture and within the actual registration window.
const activity='MOCK-POLICY-EDGE-06';
await step('live registrations '+activity,async()=>{
 const eligible=sql(`SELECT count(*) FROM "Activity" a JOIN "ActivityTrainingPolicy" p USING(activity_id) WHERE a.activity_id=${lit(activity)} AND a.status='published' AND now() BETWEEN a.registration_opens_at AND a.registration_closes_at`);
 if(eligible!=='1'){console.log('SKIP: no open scored seminar at current clock');return;}
 const {data:detail}=await api('/manager/activities/'+activity,{token:mcs});
 const sessionIds=detail.sessions.map(s=>s.sessionId);assert.ok(sessionIds.length);
 for(const s of students.filter(s=>s.enrollment_year===2026).slice(0,4)){
  if(sql(`SELECT count(*) FROM "Registration" WHERE activity_id=${lit(activity)} AND user_id=${lit(s.user_id)}`)!=='0')continue;
  const {data}=await api('/activities/'+activity+'/registrations',{token:await login(s.user_id),method:'POST',body:{sessionIds}});console.log('REGISTER '+s.user_id+' '+data.registration?.status);
 }
});
console.log('COUNTS '+JSON.stringify(rows(`SELECT 'Student' AS name,count(*) AS n FROM "Student" UNION ALL SELECT 'Manager',count(*) FROM "Manager" UNION ALL SELECT 'Semester',count(*) FROM "Semester" UNION ALL SELECT 'Activity',count(*) FROM "Activity" UNION ALL SELECT 'ManagerFaculty active',count(*) FROM "ManagerFaculty" WHERE revoked_at IS NULL UNION ALL SELECT 'StudentSemesterFaculty current',count(*) FROM "StudentSemesterFaculty" WHERE semester_id=20261 UNION ALL SELECT 'TrainingPolicyEvidence',count(*) FROM "TrainingPolicyEvidence" UNION ALL SELECT 'Registration',count(*) FROM "Registration" UNION ALL SELECT 'Participation',count(*) FROM "Participation" UNION ALL SELECT 'ManagedRequest',count(*) FROM "ManagedRequest"`)));
console.log('DEFERRED: historical binding/authority and official awards, bulk historical registration, full F10 workflow seed, owner review of other activity mappings. Existing D35 requests and scores preserved.');
console.log('BLOCKERS '+JSON.stringify(failures));if(failures.length)process.exitCode=2;
