// Local HandbookDemo only. Place in docs/fixtures/.
// Default: restore authority. Optional --prepare-uc21 or --prepare-uc22-f10.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const args = process.argv.slice(2);
assert.ok(args.every(x => ['--prepare-uc21','--prepare-uc22-f10','--renew-window'].includes(x)), 'Usage: node docs/fixtures/f7-f10-handbook-prepare.mjs [--prepare-uc21] [--prepare-uc22-f10] [--renew-window]');
const prepareRequests = args.includes('--prepare-uc22-f10');
assert.ok(!args.includes('--renew-window') || prepareRequests, '--renew-window requires --prepare-uc22-f10');
const prepareActivity = args.includes('--prepare-uc21');
const container = 'myhcmus-f7-f10-d35-demo-db-1';
const policyKey = 'hcmus-1028-2020-handbook-v1';
const interpretationRevision = 'training-policy-config-v1';
const semesterId = '20261';
const managerId = 'SEED-MANAGER';
const facultyId = 'SEED-FAC-MCS';
const expectedRoster = [
  {student:'SEED-STUDENT-1', faculty:'SEED-FAC-MCS'},
  {student:'SEED-STUDENT-2', faculty:'SEED-FAC-IT'},
  {student:'SEED-STUDENT-3', faculty:'SEED-FAC-MCS'},
];
const docker = (...args) => execFileSync('docker', args, { encoding:'utf8', timeout:20000, maxBuffer:1024*1024 }).trim();
assert.ok(!process.env.DOCKER_HOST && !process.env.DOCKER_CONTEXT, 'Select a local Docker context without overrides');
assert.match(docker('context','inspect','--format','{{.Endpoints.docker.Host}}'), /^(npipe:|unix:)/);
const [target] = JSON.parse(docker('inspect',container));
assert.ok(target.State.Running, 'Start HandbookDemo first');
assert.equal(target.Config.Labels['com.docker.compose.project'],'myhcmus-f7-f10-d35-demo');
assert.deepEqual(target.HostConfig.PortBindings, {'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'15436'}]});
assert.equal(target.Mounts.find(m=>m.Destination==='/var/lib/postgresql')?.Name,'myhcmus-f7-f10-d35-demo_postgres');
// PostgreSQL access is read-only. All business mutations are through authenticated HTTP APIs.
function sql(query) {
  return docker('exec','-e','PGOPTIONS=-c default_transaction_read_only=on',container,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres','-d','myHCMUS','-c',query);
}
const rows = query => JSON.parse(sql(`SELECT coalesce(json_agg(q),'[]'::json) FROM (${query}) q`));
assert.equal(sql(`SELECT system_identifier,(SELECT count(*) FROM public.schema_migrations),(SELECT origin FROM public.numbered_migration_plans WHERE version='d3.2-v5' AND completed_at IS NOT NULL) FROM pg_control_system()`),'7718719823717224491|51|fresh','Unexpected database identity or release');
assert.equal(sql(`SELECT count(*) FROM "SemesterTrainingPolicy" p JOIN "Semester" s USING(semester_id) WHERE semester_id=20261 AND policy_key='${policyKey}' AND interpretation_revision='${interpretationRevision}' AND initialized_current AND (statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN s.starts_at AND s.ends_at`),'1','Current handbook binding is missing');
const launcherEnv = readFileSync(new URL('../../src/server/.env.d35-handbook',import.meta.url),'utf8');
for (const [key,value] of Object.entries({DB_HOST:'127.0.0.1',DB_PORT:'15436',DB_NAME:'myHCMUS',DB_USER:'app_runtime',PORT:'18086'})) {
  assert.ok(launcherEnv.split(/\r?\n/).includes(key+'='+value),'Unexpected launcher setting '+key);
}
assert.deepEqual(rows(`SELECT user_id AS student,faculty_id AS faculty FROM "Student" ORDER BY user_id`), expectedRoster, 'Unexpected student roster; do not certify automatically');
const emails = Object.fromEntries(rows(`SELECT user_id,email FROM "User" WHERE user_id IN ('SEED-ADMIN','SEED-MANAGER','SEED-STUDENT-1','SEED-STUDENT-3')`).map(r=>[r.user_id,r.email]));
assert.ok(process.env.D35_DEMO_PASSWORD,'Set D35_DEMO_PASSWORD in this process');
const base = 'http://127.0.0.1:18086/api/v1';
async function api(path,{token,method='GET',body,headers={}}={}) {
  const response = await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{...headers,...(token&&{authorization:'Bearer '+token}),...(body!==undefined&&{'content-type':'application/json'})},
    ...(body!==undefined&&{body:JSON.stringify(body)})});
  const result = await response.json().catch(()=>null);
  if (!response.ok || !result || result.success===false) {
    throw Object.assign(new Error(`${method} ${path}: HTTP ${response.status} (${result?.error?.code ?? result?.code ?? 'API failure'})`),{status:response.status});
  }
  return {data:result.data??result.payload?.data??result,etag:response.headers.get('etag')};
}
async function login(id) {
  assert.ok(emails[id], 'Missing demo user '+id);
  const password = id==='SEED-ADMIN' ? process.env.D35_ADMIN_PASSWORD || process.env.D35_DEMO_PASSWORD : process.env.D35_DEMO_PASSWORD;
  const {data} = await api('/auth/login',{method:'POST',body:{email:emails[id],password}});
  const token = data.token??data.accessToken;
  assert.ok(token,'Login returned no access token');
  assert.equal(JSON.parse(Buffer.from(token.split('.')[1],'base64url')).sub,id);
  return token;
}
const authority = '/admin/training-authority';
const assignmentPath = authority+'/manager-faculties/'+managerId+'/'+facultyId;
const rosterPath = authority+'/semesters/'+semesterId+'/roster';
const getAssignments = () => rows(`SELECT manager_user_id AS manager,faculty_id AS faculty,revision,revoked_at IS NULL AS active FROM "ManagerFaculty" ORDER BY manager_user_id,faculty_id`);
const getRoster = () => rows(`SELECT student_user_id AS student,faculty_id AS faculty FROM "StudentSemesterFaculty" WHERE semester_id=20261 ORDER BY student_user_id`);
function checkAuthority(assignments,roster) {
  assert.ok(assignments.every(r=>r.manager===managerId&&r.faculty===facultyId&&r.active===true), 'Unexpected or revoked Manager assignment; no automatic replacement');
  assert.ok(roster.every(r=>expectedRoster.some(e=>e.student===r.student&&e.faculty===r.faculty)), 'Existing certified facts disagree; do not overwrite');
}
// Read API before any mutation, to avoid a wrong backend or invalid login.
const admin = await login('SEED-ADMIN');
const student3 = await login('SEED-STUDENT-3');
const {data:summary} = await api('/training-scores/me/current-policy-summary',{token:student3});
assert.equal(String(summary.semesterId),semesterId);
assert.equal(summary.policyKey,policyKey);
await api(assignmentPath,{token:admin});
let assignments = getAssignments();
let roster = getRoster();
checkAuthority(assignments,roster);
const reason = 'Initialize synthetic HandbookDemo authority from the previously reviewed local F7/F10 roster';
if (!assignments.length) {
  await api(assignmentPath,{token:admin,method:'PUT',body:{action:'grant',reason,expectedRevision:0}});
  assignments = getAssignments();
  assert.equal(assignments.length,1,'Assignment not persisted on the expected demo DB');
  checkAuthority(assignments,roster);
  console.log('Created ManagerFaculty assignment: MCS');
} else console.log('ManagerFaculty assignment already present');
if (!roster.length) {
  await api(rosterPath,{token:admin,method:'POST',body:{reason}});
} else {
  for (const e of expectedRoster.filter(e=>!roster.some(r=>r.student===e.student))) {
    await api(rosterPath,{token:admin,method:'POST',body:{student:e.student,reason}});
  }
}
roster = getRoster();
checkAuthority(getAssignments(),roster);
assert.deepEqual(roster,expectedRoster,'Certified roster does not match the reviewed fixture');
console.log('Verified 1 ManagerFaculty and 3 StudentSemesterFaculty rows via read-only DB checks');
const manager = await login('SEED-MANAGER');
const evidenceOptions = '/manager/training-score-evidence/options?kind=non_activity&semesterId=20261&facultyId=';
const {data:evidence} = await api(evidenceOptions+facultyId,{token:manager});
assert.ok(evidence.groups.some(group=>group.groupKey==='4.2'),'Handbook blood donation option not available');
await assert.rejects(api(evidenceOptions+'SEED-FAC-IT',{token:manager}),error=>[403,404].includes(error.status));
console.log('Manager: MCS evidence allowed; IT evidence denied');
if (!prepareActivity) {
  console.log('Authority preparation complete. No Activity, Attendance or TrainingScore was created.');
} else {
  // Reuse the UC21 setup pattern from f7-f10-prepare.mjs, with handbook rule and IDs.
  const student1 = await login('SEED-STUDENT-1');
  const title = '[D35-01] Academic skills seminar and session eligibility';
  const description = 'Synthetic HandbookDemo UC21 fixture. No real event.';
  const activities = '/manager/activities';
  const {data:list} = await api(activities+'?q='+encodeURIComponent(title),{token:manager});
  const matches = list.items.filter(item=>item.title===title);
  assert.ok(matches.length<=1,'Duplicate fixture title');
  const fixture = matches[0];
  const detail = id=>api(activities+'/'+id,{token:manager});
  const organizations = rows(`SELECT DISTINCT o.organization_id::text AS id,o.type FROM "OrganizationMember" m JOIN "Organization" o USING(organization_id) WHERE m.user_id='SEED-MANAGER' AND m.scope_level IS NOT NULL AND m.starts_at<=CURRENT_TIMESTAMP AND (m.ends_at IS NULL OR m.ends_at>CURRENT_TIMESTAMP) AND o.is_active ORDER BY o.type,o.organization_id::text`);
  const office = organizations.filter(o=>o.type==='student_affairs_office');
  const candidates = office.length===1?office:organizations;
  assert.equal(candidates.length,1,'Expected one eligible organizer; inspect organization memberships before fixture creation');
  const organizationId = candidates[0].id;
  const categoryId = sql(`SELECT category_id::text FROM "Activity" WHERE activity_id='MOCK-academic_communication_2026' AND category_id IS NOT NULL`);
  assert.match(categoryId,/^[1-9][0-9]*$/,'Missing academic workshop category');
  const tuple = rows(`SELECT v.criterion_id::text AS "criterionId",v.policy_version_id::text AS "policyVersionId" FROM "ScoringPolicyVersion" v JOIN "ScoreCriterion" c USING(criterion_id) JOIN "Semester" s USING(semester_id) WHERE v.semester_id=20261 AND c.code='SEED-ACADEMIC' AND c.is_active AND v.weight=1 AND 5 BETWEEN v.min_points AND v.max_points AND greatest(v.activation_at,v.activated_at)<=(s.starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND isfinite(v.activation_at) AND isfinite(v.activated_at)`);
  assert.equal(tuple.length,1,'Expected one compatible academic scoring version');
  if (fixture) {
    assert.ok(['ongoing','completed'].includes(fixture.status),'A partial draft/published fixture exists; inspect it before retry. No duplicates will be created.');
    const {data} = await detail(fixture.activityId);
    assert.equal(data.description,description,'Unexpected existing activity');
    assert.equal(String(data.organizationId),organizationId);
  }
  const now=Date.now();
  const at=seconds=>new Date(now+seconds*1000).toISOString();
  const created=fixture??(await api(activities,{token:manager,method:'POST',body:{
    title,description,organizationId,categoryId,semesterId,scoringSemesterId:semesterId,
    eligibility:{facultyIds:[facultyId],enrollmentYears:[]},capacity:5,minAttendedSessions:1,
    registrationOpensAt:at(-20),registrationClosesAt:at(65),sessions:[
      {startsAt:at(75),endsAt:at(90),location:'D35 fixture room',accessMode:'offline',mandatory:true},
      {startsAt:at(95),endsAt:at(110),location:'D35 fixture room',accessMode:'offline',mandatory:false},
    ],
  }})).data;
  const id=created.activityId;
  assert.ok(id);
  console.log((fixture?'Found ':'Created ')+id);
  const path=activities+'/'+id;
  async function change(suffix,body) {
    const {etag}=await detail(id);
    assert.ok(etag);
    await api(path+suffix,{token:manager,method:'POST',body,headers:{'if-match':etag}});
  }
  if (!fixture) {
    await change('/publish');
    await api(path+'/training-policy',{token:manager,method:'POST',body:{
      semesterId,policyKey,interpretationRevision,mode:'required_numeric_base',ruleKey:'1.9.seminar',...tuple[0],
      publicationRef:'D35-01-academic-seminar',reason:'Synthetic seminar with mandatory and optional attendance sessions',
    }});
  }
  const binding=rows(`SELECT b.policy_key,b.base_rule_key,a.base_points::text AS points FROM "ActivityTrainingPolicy" b JOIN "ActivityScore" a USING(activity_id,policy_version_id) JOIN "Activity" x USING(activity_id) WHERE x.title='[D35-01] Academic skills seminar and session eligibility'`);
  assert.deepEqual(binding,[{policy_key:policyKey,base_rule_key:'1.9.seminar',points:'5.00'}],'Unexpected persisted scoring binding');
  const {data:published}=await detail(id);
  const sessions=[...published.sessions].sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  assert.deepEqual(sessions.map(s=>s.mandatory),[true,false]);
  const {data:registered}=await api(path+'/registrations',{token:manager});
  assert.ok(registered.items.every(item=>['SEED-STUDENT-3','SEED-STUDENT-1'].includes(item.student.id)),'Unexpected fixture registrations');
  const registrations=[];
  for (const [studentId,token] of [['SEED-STUDENT-3',student3],['SEED-STUDENT-1',student1]]) {
    const registration=registered.items.find(row=>row.student.id===studentId&&row.status==='confirmed')??
      (!fixture&&(await api('/activities/'+id+'/registrations',{token,method:'POST',body:{sessionIds:sessions.map(s=>s.sessionId)}})).data.registration);
    assert.equal(registration?.status,'confirmed');
    registrations.push(registration.id);
  }
  if (!fixture) await change('/transitions',{to:'ongoing'});
  if (fixture?.status!=='completed') {
    console.log('Waiting for the actual fixture sessions to end (no clock changes)');
    await wait(Math.max(0,Date.parse(sessions.at(-1).endsAt)+1000-Date.now()));
    await change('/transitions',{to:'completed'});
  }
  const attendance='/manager/attendance-result';
  for (const [index,{sessionId}] of sessions.entries()) {
    const sessionPath=attendance+'/activities/'+id+'/sessions/'+sessionId;
    const saved=await api(sessionPath+'?view=attendees',{token:manager});
    if (saved.data.session.listState!=='missing') {
      assert.deepEqual(saved.data.items.map(row=>row.student.studentNumber),[index===0?'SEED-STUDENT-3':'SEED-STUDENT-1']);
      continue;
    }
    const draft=await api(sessionPath+'/previews',{token:manager,method:'POST',body:{operation:'create',registrationIds:[registrations[index]]}});
    await api(attendance+'/previews/'+draft.data.previewId+'/confirm',{token:manager,method:'POST',body:{confirmed:true},headers:{'if-match':draft.etag,'idempotency-key':randomUUID()}});
  }
  const {data:versions}=await api(attendance+'/activities/'+id+'/versions',{token:manager});
  if (!versions.items.length) {
    const {data:proposal}=await api(attendance+'/activities/'+id+'/proposal',{token:manager});
    assert.ok(proposal.canConfirm,'Proposal blockers: '+JSON.stringify(proposal.blockers));
    assert.equal(proposal.participantCount,1);
    assert.equal(proposal.items.find(row=>row.student.studentNumber==='SEED-STUDENT-3')?.difference,'added');
    assert.equal(proposal.items.find(row=>row.student.studentNumber==='SEED-STUDENT-1')?.difference,'unchanged');
    console.log('UC21 ready for manual confirmation: Student 3 +5; Student 1 not eligible.');
  } else console.log('Official history already exists; left unchanged.');
  console.log('Activity '+id+'; sessions '+sessions.map(s=>s.sessionId).join(', ')+'; registrations '+registrations.join(', '));
  console.log('No official Participation confirmation, Request approval or non-activity evidence performed by this script.');
}


if (prepareRequests) {
  // This phase prepares baseline evidence and files Requests. It NEVER approves a Request
  // or confirms the UC21 official Participation list. All writes use the normal HTTP APIs.
  const evidencePath = '/manager/training-score-evidence';
  const scope = {kind:'non_activity',facultyId,semesterId};
  const studentNumber = 'SEED-STUDENT-3';
  const facts = {discipline:'none',disability:false,suspended:false,expelled:false,handbookStatus:null};
  const proofBytes = {
    recognition: 'JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSIC9GMiAzIDAgUgo+PgplbmRvYmoKMiAwIG9iago8PAovQmFzZUZvbnQgL0hlbHZldGljYSAvRW5jb2RpbmcgL1dpbkFuc2lFbmNvZGluZyAvTmFtZSAvRjEgL1N1YnR5cGUgL1R5cGUxIC9UeXBlIC9Gb250Cj4+CmVuZG9iagozIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVsdmV0aWNhLUJvbGQgL0VuY29kaW5nIC9XaW5BbnNpRW5jb2RpbmcgL05hbWUgL0YyIC9TdWJ0eXBlIC9UeXBlMSAvVHlwZSAvRm9udAo+PgplbmRvYmoKNCAwIG9iago8PAovQ29udGVudHMgOCAwIFIgL01lZGlhQm94IFsgMCAwIDU5NSA4NDIgXSAvUGFyZW50IDcgMCBSIC9SZXNvdXJjZXMgPDwKL0ZvbnQgMSAwIFIgL1Byb2NTZXQgWyAvUERGIC9UZXh0IC9JbWFnZUIgL0ltYWdlQyAvSW1hZ2VJIF0KPj4gL1JvdGF0ZSAwIC9UcmFucyA8PAoKPj4gCiAgL1R5cGUgL1BhZ2UKPj4KZW5kb2JqCjUgMCBvYmoKPDwKL1BhZ2VNb2RlIC9Vc2VOb25lIC9QYWdlcyA3IDAgUiAvVHlwZSAvQ2F0YWxvZwo+PgplbmRvYmoKNiAwIG9iago8PAovQXV0aG9yIChhbm9ueW1vdXMpIC9DcmVhdGlvbkRhdGUgKEQ6MjAwMDAxMDEwMDAwMDArMDAnMDAnKSAvQ3JlYXRvciAoYW5vbnltb3VzKSAvS2V5d29yZHMgKCkgL01vZERhdGUgKEQ6MjAwMDAxMDEwMDAwMDArMDAnMDAnKSAvUHJvZHVjZXIgKFJlcG9ydExhYiBQREYgTGlicmFyeSAtIFwob3BlbnNvdXJjZVwpKSAKICAvU3ViamVjdCAodW5zcGVjaWZpZWQpIC9UaXRsZSAoRDM1IGV4dGVybmFsIGFjYWRlbWljIGF3YXJkKSAvVHJhcHBlZCAvRmFsc2UKPj4KZW5kb2JqCjcgMCBvYmoKPDwKL0NvdW50IDEgL0tpZHMgWyA0IDAgUiBdIC9UeXBlIC9QYWdlcwo+PgplbmRvYmoKOCAwIG9iago8PAovRmlsdGVyIFsgL0FTQ0lJODVEZWNvZGUgL0ZsYXRlRGVjb2RlIF0gL0xlbmd0aCA2MjcKPj4Kc3RyZWFtCkdhczJHYyZVTDMnU1o7USdQQGBTUC9cWkAlKGQ0NE1NLldwOUtTTmxSLEJaOW8wWE9SKTYsbEptPV1YcjI1IUtDZ3IvKTVwRGROQWNUSiJPVlpsUkBpU0JIQ3BnPXQxaSEqUXM6ajFJQUk/OGVbcE8uOFg7Qz8qRjBaPGpOVz5GYkU/XkwrKEFiLTNEWCVCWXVVQyJoU3JrUik+bT1UZmhIWktLJmcxSzska2c0Kz1lJWxVVD1VUzcjKidFPUU7OTBJTE02I0o0OUpaWl9SMDImalNPa2tTVTc3XSVvYlwiMzteWiM+LjoiXUFKNnRpOCtfb0pCJSxeWURubyc5aztFLCJmZFMtTkE8YFlaamxjLE8mSEJWOiwrLClVNixIREouW0hGQ2FhbUg6YE9lSTdvNTNrWkUuJDRmXmIjR2BBTEhbQz5xQF5iR2E3RjM0KUtcaVhkXjJtN2RybEBacGw5ImJuXSUvVTolLEQmXSZYJSUvQiJFOFNSc1tgSVxpZSI4bGp1dEdAW14nXyIiMllcXWRnU2dxUCs2PyZcJlQiVjooNitEPEQlRVt1NDE6WjE9RVxfJWpVJm8iYSxWKyNuUi1hTEs2Q0QuMmZFT24tXjhxIUklZkVMbj08SlJSaTQkNEdcW103Ji8yN1lHUWtfQUxJZDd1WE5WWT9DJFMsTmsvY205QmFVRC1LalRrS0NUVUpTcjVSKHVTQlU8MHIoaChrU2UpSSY+KDdSJypXPC1AOTRxb1RRLF45R0chWl4qK3IjVmUyMDI1KWFvY2ZVRkk7Jj9aKT5LJjpfSz5wUlVGZS1uJjAiQ2NmI3MmVXB+PmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDkKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDYxIDAwMDAwIG4gCjAwMDAwMDAxMDIgMDAwMDAgbiAKMDAwMDAwMDIwOSAwMDAwMCBuIAowMDAwMDAwMzIxIDAwMDAwIG4gCjAwMDAwMDA1MTQgMDAwMDAgbiAKMDAwMDAwMDU4MiAwMDAwMCBuIAowMDAwMDAwODYyIDAwMDAwIG4gCjAwMDAwMDA5MjEgMDAwMDAgbiAKdHJhaWxlcgo8PAovSUQgCls8NjU0MDJhZTZjM2U4MjYxZDlhYWFmY2M3ZGE2ZGY2NTE+PDY1NDAyYWU2YzNlODI2MWQ5YWFhZmNjN2RhNmRmNjUxPl0KJSBSZXBvcnRMYWIgZ2VuZXJhdGVkIFBERiBkb2N1bWVudCAtLSBkaWdlc3QgKG9wZW5zb3VyY2UpCgovSW5mbyA2IDAgUgovUm9vdCA1IDAgUgovU2l6ZSA5Cj4+CnN0YXJ0eHJlZgoxNjM4CiUlRU9GCg==',
    appeal: 'JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSIC9GMiAzIDAgUgo+PgplbmRvYmoKMiAwIG9iago8PAovQmFzZUZvbnQgL0hlbHZldGljYSAvRW5jb2RpbmcgL1dpbkFuc2lFbmNvZGluZyAvTmFtZSAvRjEgL1N1YnR5cGUgL1R5cGUxIC9UeXBlIC9Gb250Cj4+CmVuZG9iagozIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVsdmV0aWNhLUJvbGQgL0VuY29kaW5nIC9XaW5BbnNpRW5jb2RpbmcgL05hbWUgL0YyIC9TdWJ0eXBlIC9UeXBlMSAvVHlwZSAvRm9udAo+PgplbmRvYmoKNCAwIG9iago8PAovQ29udGVudHMgOCAwIFIgL01lZGlhQm94IFsgMCAwIDU5NSA4NDIgXSAvUGFyZW50IDcgMCBSIC9SZXNvdXJjZXMgPDwKL0ZvbnQgMSAwIFIgL1Byb2NTZXQgWyAvUERGIC9UZXh0IC9JbWFnZUIgL0ltYWdlQyAvSW1hZ2VJIF0KPj4gL1JvdGF0ZSAwIC9UcmFucyA8PAoKPj4gCiAgL1R5cGUgL1BhZ2UKPj4KZW5kb2JqCjUgMCBvYmoKPDwKL1BhZ2VNb2RlIC9Vc2VOb25lIC9QYWdlcyA3IDAgUiAvVHlwZSAvQ2F0YWxvZwo+PgplbmRvYmoKNiAwIG9iago8PAovQXV0aG9yIChhbm9ueW1vdXMpIC9DcmVhdGlvbkRhdGUgKEQ6MjAwMDAxMDEwMDAwMDArMDAnMDAnKSAvQ3JlYXRvciAoYW5vbnltb3VzKSAvS2V5d29yZHMgKCkgL01vZERhdGUgKEQ6MjAwMDAxMDEwMDAwMDArMDAnMDAnKSAvUHJvZHVjZXIgKFJlcG9ydExhYiBQREYgTGlicmFyeSAtIFwob3BlbnNvdXJjZVwpKSAKICAvU3ViamVjdCAodW5zcGVjaWZpZWQpIC9UaXRsZSAoRDM1IG1pc3NpbmcgYmxvb2QgZG9uYXRpb24gZXZpZGVuY2UpIC9UcmFwcGVkIC9GYWxzZQo+PgplbmRvYmoKNyAwIG9iago8PAovQ291bnQgMSAvS2lkcyBbIDQgMCBSIF0gL1R5cGUgL1BhZ2VzCj4+CmVuZG9iago4IDAgb2JqCjw8Ci9GaWx0ZXIgWyAvQVNDSUk4NURlY29kZSAvRmxhdGVEZWNvZGUgXSAvTGVuZ3RoIDYyMQo+PgpzdHJlYW0KR2FzMkdjJlVMMydTWjtRJ1BCRzU4ZkVKSCFddGppTU0rTmNRdGUrVTBvNz5zUDhIOmk7bCJeNjNYTUBOZVVTaVRFTlQsb0Y3LTo+NFN0OTdULCw1LGlSPEMvcGdBSDFeXlwoW1ReOEFTcV1NWjJtZWNHQVhcTEwpQCI/UWo+OyxLNUhzYTM1UFYkTk03QzEpQ04kXHNralYtQ2VaajY6PG0pKFw7QlNWO05URURCT2NNSVxYWkRxSTIiMXFnOyUlL1RVT2ZGJ29hXDdxdXBuKURfT0kiXkhyViwhQEBqZS5eISZJKTJsLmVrX0FrcHQlbC9NcigtcSVYIipsSWFNT1NoMyFNQS1RPFFGKWBmLERrVGY7WDozYGRASGUjRXRDZzxSJ3QwI0ohRnFFQmw1Xm9zMitcTkMrWip0P0tmQ0EkWyY+SS4lMzVoRz1QV0liOUtYLj4kajwwKVwyQlljXEZGdEhRS1ZWaGtWcVAwNDg8NltfOkcmLUUoTlpXQDU8Q0M1ZUEhbGRCYSNJWiNCYmc7cHJBKTRtWmJhOmQmX1dsbCUyUypbdGkkZlwzZjdvZTcxIiMlIU87U1NtamdvOmloaGViYCk/NzBTMzU4JW5oXT5HJmg4Q2UsXmM9TER0Niw+PlheL01FPzBAK2c6MlEzQ3RRL3NJbmxKYDowa1RZbE5QblZKMVVTb1xxUEwrPyJtXT1SKmNGTDFpcCxrMklHJS5Ya0ZTcEM1bEdSYzxTYTFlKk0/XUQrWz5sKE5Mb0dldDFFKlVdQFFCbzNsQ3Q3MlUpPE5aZDxLTSgyW1IwaEpxbFI7a1JAW34+ZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgOQowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwNjEgMDAwMDAgbiAKMDAwMDAwMDEwMiAwMDAwMCBuIAowMDAwMDAwMjA5IDAwMDAwIG4gCjAwMDAwMDAzMjEgMDAwMDAgbiAKMDAwMDAwMDUxNCAwMDAwMCBuIAowMDAwMDAwNTgyIDAwMDAwIG4gCjAwMDAwMDA4NzAgMDAwMDAgbiAKMDAwMDAwMDkyOSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9JRCAKWzwxMmUzYmJhZTgxNjk4ODdiOWU3OGM1NzQ1MzIyYWRjMD48MTJlM2JiYWU4MTY5ODg3YjllNzhjNTc0NTMyMmFkYzA+XQolIFJlcG9ydExhYiBnZW5lcmF0ZWQgUERGIGRvY3VtZW50IC0tIGRpZ2VzdCAob3BlbnNvdXJjZSkKCi9JbmZvIDYgMCBSCi9Sb290IDUgMCBSCi9TaXplIDkKPj4Kc3RhcnR4cmVmCjE2NDAKJSVFT0YK',
  };
  const q = new URLSearchParams(scope);
  const options = (await api(evidencePath+'/options?'+q,{token:manager})).data;
  assert.equal(options.policyKey,policyKey);
  assert.equal(options.interpretationRevision,interpretationRevision);
  const reasonPrefix = 'D35 synthetic local acceptance / 20261: ';
  const specs = [
    {groupKey:'gpa',value:{kind:'measurement',measurement:8.5},rule:'1.2.gpa-8',points:10,reason:reasonPrefix+'reviewed mock academic transcript GPA 8.5'},
    {groupKey:'2.1',value:{kind:'rule',ruleKey:'2.1.compliance'},rule:'2.1.compliance',points:15,reason:reasonPrefix+'reviewed mock university compliance record'},
    {groupKey:'course-feedback',value:{kind:'measurement',measurement:0.8},rule:'2.2.course-feedback',points:5,reason:reasonPrefix+'reviewed mock course feedback completion 80 percent'},
    {groupKey:'6.2',value:{kind:'rule',ruleKey:'6.2.residence-failure'},rule:'6.2.residence-failure',points:-15,reason:reasonPrefix+'reviewed mock residence declaration failure'},
  ];
  for (const spec of specs) {
    const group=options.groups.find(g=>g.groupKey===spec.groupKey);
    assert.equal(group?.identity,'semester_assessment','Unexpected assessment group '+spec.groupKey);
    assert.ok(group.rules.some(r=>r.ruleKey===spec.rule && Number(r.fixedPoints)===spec.points),'Rule or points mismatch '+spec.rule);
  }
  const contextRows = () => rows(`SELECT discipline,disability,suspended,expelled,handbook_status AS "handbookStatus" FROM "TrainingAssessmentContext" WHERE student_user_id='SEED-STUDENT-3' AND semester_id=20261`);
  const contextBefore=contextRows();
  if (!contextBefore.length) {
    await api(evidencePath+'/assessment-context',{token:manager,method:'POST',body:{scope,studentNumber,facts,reason:reasonPrefix+'reviewed standard assessment context',expectedVerifiedAt:null}});
    assert.deepEqual(contextRows(),[facts]);
    console.log('Published Student 3 assessment context');
  } else {
    assert.deepEqual(contextBefore,[facts],'Existing assessment facts differ. Do not overwrite.');
    console.log('Assessment context already present');
  }
  const getRecords=async()=>{
    const out=(await api(evidencePath+'/records?'+q+'&studentNumber='+studentNumber+'&page=1&limit=50',{token:manager})).data;
    assert.ok(Array.isArray(out.items));
    assert.ok(out.pagination.totalPages<=1,'Review existing records before proceeding');
    return out.items;
  };
  function same(record,spec) {
    return record.state==='confirmed' && record.occurrenceRef===null && record.rawPoints!==null && Number(record.rawPoints)===spec.points &&
      record.value?.kind===spec.value.kind && (spec.value.kind==='measurement'?record.value.measurement===spec.value.measurement:record.value.ruleKey===spec.rule);
  }
  const before=await getRecords();
  const missing=[];
  for (const spec of specs) {
    const old=before.filter(r=>r.groupKey===spec.groupKey);
    if (!old.length) missing.push(spec);
    else assert.ok(old.length===1 && same(old[0],spec),'Existing evidence differs for '+spec.groupKey+'; no correction or revocation performed');
  }
  if (missing.length) {
    const preview=await api(evidencePath+'/previews',{token:manager,method:'POST',body:{scope,rows:missing.map(({groupKey,value,reason})=>({studentNumber,groupKey,value,reason}))}});
    assert.equal(preview.data.policyKey,policyKey);
    assert.equal(preview.data.status,'open');
    assert.ok(preview.etag);
    assert.equal(preview.data.items.length,missing.length);
    for (const [i,item] of preview.data.items.entries()) {
      assert.equal(item.disposition,'ready','Preview '+item.rowId+': '+JSON.stringify(item.issues));
      assert.notEqual(item.proposedPoints,null);
      assert.equal(Number(item.proposedPoints),missing[i].points);
      assert.ok(item.issues.length===0,'Review prerequisite: '+JSON.stringify(item.issues));
    }
    const receipt=(await api(evidencePath+'/previews/'+preview.data.previewId+'/confirm',{token:manager,method:'POST',headers:{'If-Match':preview.etag,'Idempotency-Key':randomUUID()},body:{confirmedRowIds:preview.data.items.map(i=>i.rowId),acknowledgeCorrectionsAndRevocations:false}})).data;
    assert.equal(receipt.items.length,missing.length);
    assert.ok(receipt.items.every(i=>['recorded','unchanged'].includes(i.disposition)),'Unexpected confirmation result');
    console.log('Confirmed '+missing.length+' baseline UC22 evidence rows; receipt '+receipt.previewId);
  } else console.log('UC22 baseline already recorded');
  const after=await getRecords();
  assert.ok(specs.every(spec=>after.some(r=>r.groupKey===spec.groupKey&&same(r,spec))),'Baseline evidence readback mismatch');
  console.log('Verified UC22 baseline: +10 GPA, +15 compliance, +5 course feedback, -15 residence (net +15)');

  // Open a bounded synthetic appeal window; existing open windows are preserved.
  const windowPath='/manager/appeal-windows/'+facultyId+'/'+semesterId;
  let window=(await api(windowPath,{token:manager})).data;
  const now=Date.now();
  const open=window.version>0 && Date.parse(window.opensAt)<=now && now<Date.parse(window.closesAt);
  if (!open) {
    assert.ok(window.version===0||args.includes('--renew-window'),'Existing appeal window is closed/future. Inspect it; use --renew-window only to deliberately replace the demo window.');
    const termEnd=Date.parse(sql(`SELECT ends_at::text FROM "Semester" WHERE semester_id=20261`)+'T23:59:59+07:00');
    const end=Math.min(now+7*86400000,termEnd);
    assert.ok(end>now,'Term expired');
    const local=ms=>new Date(ms+7*3600000).toISOString().replace('Z','+07:00');
    window=(await api(windowPath,{token:manager,method:'PUT',headers:{'Idempotency-Key':randomUUID()},body:{expectedVersion:window.version,opensAt:local(now-60000),closesAt:local(end)}})).data.current;
  }
  assert.ok(Date.parse(window.opensAt)<=Date.now()&&Date.now()<Date.parse(window.closesAt),'Window not open');
  console.log('MCS appeal window ready, closes '+window.closesAt);

  const recognitionSubject='[D35-01] External academic award';
  const appealSubject='assessment:4.2';
  const existing=kind=>rows(`SELECT COALESCE(appeal_id::text,'m-'||request_id::text) AS "requestId", status FROM "ManagedRequest" WHERE owner_id='SEED-STUDENT-3' AND semester_id=20261 AND kind='${kind}' AND ${kind==='external_recognition'?"external_subject='[D35-01] External academic award'":"policy_subject='assessment:4.2'"}`);
  async function file(kind,fields,opts,pdfKind) {
    const previous=existing(kind);
    assert.ok(previous.length<=1,'Duplicate existing requests; inspect manually');
    if (previous.length) {
      console.log('Preserved existing '+kind+': '+previous[0].requestId+' ('+previous[0].status+')');
      return previous[0].requestId;
    }
    assert.equal(opts.availability,'ready',kind+' blocked: '+JSON.stringify(opts.blockerCodes));
    assert.ok(opts.contextToken,'No authorized filing context');
    const key=randomUUID();
    const form=new FormData();
    form.set('operation','create'); form.set('draftKey',key);
    form.set('file',new Blob([Buffer.from(proofBytes[pdfKind],'base64')],{type:'application/pdf'}),'d35-'+pdfKind+'-synthetic.pdf');
    const response=await fetch(base+'/requests/evidence-uploads',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{authorization:'Bearer '+student3,'Idempotency-Key':key},body:form});
    const result=await response.json().catch(()=>null);
    assert.ok(response.status===201&&result?.data?.original?.handle,'Evidence upload failed: HTTP '+response.status+' ('+(result?.error?.code??'unknown')+')');
    const filed=(await api('/requests',{token:student3,method:'POST',headers:{'Idempotency-Key':key},body:{type:kind,draftKey:key,contextToken:opts.contextToken,uploadHandles:[result.data.original.handle],...fields}})).data;
    const id=filed.original.requestId;
    assert.ok(id);
    assert.deepEqual(existing(kind).map(r=>r.requestId),[id],'Request did not persist on selected demo DB');
    console.log('Filed '+kind+': '+id+' ('+filed.current.status+')');
    return id;
  }
  const recognitionExisting=existing('external_recognition');
  let recognitionId;
  if (recognitionExisting.length) {
    assert.equal(recognitionExisting.length,1,'Duplicate recognition');
    recognitionId=recognitionExisting[0].requestId;
    console.log('Preserved existing Recognition: '+recognitionId);
  } else {
    const opts=(await api('/requests/filing-options?type=external_recognition&semesterId=20261',{token:student3})).data;
    assert.equal(opts.availability,'ready','Recognition filing unavailable');
    assert.ok(opts.semesters.some(s=>s.id===semesterId));
    const proposedRule=opts.ruleChoices.find(c=>c.rule.policyKey===policyKey&&c.rule.ruleKey==='5.6.external-award'&&c.semesterId===semesterId)?.rule;
    assert.ok(proposedRule,'External award handbook rule not offered');
    // Category is a separate catalogue. Reuse the category of the existing academic workshop.
    const category=sql(`SELECT category_id::text FROM "Activity" WHERE activity_id='MOCK-academic_communication_2026'`);
    assert.ok(opts.categories.some(c=>c.id===category),'Academic category is not offered; inspect filing options');
    recognitionId=await file('external_recognition',{subject:recognitionSubject,categoryCode:category,proposedRule,description:'Synthetic local fixture only. D35 Synthetic Award Organization / D35-EXT-AWARD-001; 2026-12-01 10:00 +07:00. Simulated qualifying external academic award. Reviewer must verify fixture eligibility.'},opts,'recognition');
  }
  let appealId;
  const appealExisting=existing('non_activity_score_appeal');
  if (appealExisting.length) {
    assert.equal(appealExisting.length,1,'Duplicate appeal');
    appealId=appealExisting[0].requestId;
    console.log('Preserved existing blood donation Appeal: '+appealId);
  } else {
    const params=new URLSearchParams({type:'non_activity_score_appeal',semesterId,policySubjectRef:appealSubject});
    const opts=(await api('/requests/filing-options?'+params,{token:student3})).data;
    assert.equal(opts.selectedRecord?.state,'missing','Blood donation is not an authoritative missing assessment; do not file');
    appealId=await file('non_activity_score_appeal',{semesterId,policySubjectRef:appealSubject,claim:'missing',description:'Synthetic local fixture only. D35 Synthetic Blood Donation Unit / D35-BLOOD-001; voluntary donation on 2026-12-02 09:00 +07:00. Certificate omitted from semester assessment. Request review for handbook 4.2.'},opts,'appeal');
  }
  for (const id of [recognitionId,appealId]) {
    const detail=await api('/requests/'+encodeURIComponent(id),{token:student3});
    console.log('Student request '+id+' status '+detail.data.request.status);
    try {
      await api('/manager/appeals/'+encodeURIComponent(id)+'/review-context?view=open',{token:manager});
      console.log('Manager review context accessible: '+id);
    } catch (err) {
      if (![403,404,409,503].includes(err.status)) throw err;
      console.log('BLOCKER: Manager review context '+id+' HTTP '+err.status+'; inspect assignment/authority before approval.');
    }
  }
  const finalSummary=(await api('/training-scores/me/policy-summary?semesterId=20261',{token:student3})).data;
  console.log('Current authoritative summary: '+JSON.stringify({status:finalSummary.status,total:finalSummary.total,classification:finalSummary.classification,classificationStatus:finalSummary.classificationStatus,reasonCodes:finalSummary.reasonCodes}));
  console.log('D37 preparation finished. UC21 official confirmation and Request approvals remain manual. UC26 positive missing-award scenario is not fabricated.');
}