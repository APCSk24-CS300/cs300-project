import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const container = 'myhcmus-f7-f10-local-db-1';
const run = process.argv[2] ?? '01';
assert.match(run, /^[0-9]{2}$/);
assert.ok(!process.env.DOCKER_HOST && !process.env.DOCKER_CONTEXT);
const docker = (...args) => execFileSync('docker', args, { encoding:'utf8' }).trim();
assert.match(docker('context','inspect','--format','{{.Endpoints.docker.Host}}'), /^(npipe:|unix:)/);
const [target] = JSON.parse(docker('inspect',container));
assert.ok(target.State.Running);
assert.deepEqual(target.HostConfig.PortBindings, { '5432/tcp':[{HostIp:'127.0.0.1',HostPort:'15432'}] });
assert.equal(target.Mounts.find(m=>m.Destination==='/var/lib/postgresql')?.Name,'myhcmus-f7-f10-local_postgres');
const identity = docker('exec',container,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres','-d','myHCMUS','-c',
	"SELECT system_identifier,(SELECT count(*) FROM public.schema_migrations),(SELECT origin FROM public.numbered_migration_plans WHERE version='d3.2-v3' AND completed_at IS NOT NULL) FROM pg_control_system()");
assert.equal(identity,'7716921209600155691|49|f7');
const launcherEnv = readFileSync(new URL('../../src/server/.env',import.meta.url),'utf8');
for (const [key,value] of Object.entries({DB_HOST:'127.0.0.1',DB_PORT:'15432',DB_NAME:'myHCMUS',DB_USER:'app_runtime',PORT:'18080'})) {
	assert.ok(launcherEnv.split(/\r?\n/).includes(key+'='+value),'Unexpected launcher setting '+key);
}

const base = 'http://127.0.0.1:18080/api/v1';
const password = process.env.D34_DEMO_PASSWORD;
assert.ok(password,'Set D34_DEMO_PASSWORD in this process to the existing seeded demo password');
const title = '[D34-' + run + '] Research participation and session eligibility';
const description = 'Synthetic local fixture '+run+' for manual acceptance. No real event.';

async function api(path, { token, method='GET', body, headers={} } = {}) {
	const response = await fetch(base+path, { method, redirect:'error', signal:AbortSignal.timeout(12000),
		headers:{ ...headers, ...(token && { authorization:'Bearer '+token }),
			...(body !== undefined && { 'content-type':'application/json' }) },
		...(body !== undefined && { body:JSON.stringify(body) }) });
	const result = await response.json();
	if (!response.ok) {
		const code = result.error?.code ?? result.code ?? 'API failure';
		throw Object.assign(new Error(method+' '+path+' returned '+response.status+' ('+code+')'),{status:response.status});
	}
	return { data:result.data ?? result.payload?.data ?? result, etag:response.headers.get('etag') };
}

async function login(email, id) {
	const { data } = await api('/auth/login',{ method:'POST', body:{email,password} });
	const token = data.token ?? data.accessToken;
	assert.ok(token,'Login returned no token (response fields: '+Object.keys(data).join(', ')+')');
	const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
	assert.equal(claims.sub,id,'Unexpected authenticated account');
	return token;
}

const manager = await login('manager@example.com','SEED-MANAGER');
const student3 = await login('student3@example.com','SEED-STUDENT-3');
const student1 = await login('student1@example.com','SEED-STUDENT-1');
const activities = '/manager/activities';
const {data:list} = await api(activities+'?q='+encodeURIComponent(title),{token:manager});
const matches = list.items.filter(item=>item.title===title);
assert.ok(matches.length<=1, 'The fixture title already has multiple matches');
const fixture = matches[0];
const detail = async id=>api(activities+'/'+id,{token:manager});
const proposalPath = id=>'/manager/attendance-result/activities/'+id+'/proposal';
if (fixture) {
	assert.ok(['ongoing','completed'].includes(fixture.status),'This run requires manual inspection before retry.');
	const {data} = await detail(fixture.activityId);
	assert.equal(data.description,description,'The matching Activity is not this fixture');
	assert.equal(data.organizationId,'13');
}

const at = seconds=>new Date(now+seconds*1000).toISOString();
const now = Date.now();
const created = fixture ?? (await api(activities,{token:manager,method:'POST',body:{
	title, description,
	organizationId:'13',categoryId:'1',semesterId:'20261',scoringSemesterId:'20261',
	eligibility:{facultyIds:['SEED-FAC-MCS'],enrollmentYears:[]},capacity:5,minAttendedSessions:1,
	registrationOpensAt:at(-20),registrationClosesAt:at(65),
	sessions:[
		{startsAt:at(75),endsAt:at(90),location:'D34 fixture room',accessMode:'offline',mandatory:true},
		{startsAt:at(95),endsAt:at(110),location:'D34 fixture room',accessMode:'offline',mandatory:false},
	],
}})).data;
const id = created.activityId;
assert.ok(id);
console.log((fixture ? 'Found ' : 'Created ')+id+' '+title);
const path = activities+'/'+id;
async function change(suffix,body) {
	const {etag} = await detail(id);
	assert.ok(etag);
	await api(path+suffix,{token:manager,method:'POST',body,headers:{'if-match':etag}});
}
if (!fixture) {
	await change('/publish');
	await api(path+'/training-policy',{token:manager,method:'POST',body:{
	semesterId:'20261',policyKey:'hcmus-1028-2020-v1',interpretationRevision:'function7-v2.2',
	mode:'required_numeric_base',ruleKey:'1.3.1.participation',criterionId:'1',policyVersionId:'1',
	publicationRef:'D34-'+run+'-research',reason:'Local acceptance fixture with declared mandatory and optional sessions',
	}});
}
const {data:published} = await detail(id);
const sessions = [...published.sessions].sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
assert.deepEqual(sessions.map(session=>session.mandatory),[true,false]);
const {data:roster} = await api(path+'/registrations',{token:manager});
assert.ok(roster.items.every(item=>['SEED-STUDENT-3','SEED-STUDENT-1'].includes(item.student.id)),
	'The fixture has unexpected registrations. Review the roster before any fixture changes.');
const registrations = [];
for (const [studentId,token] of [['SEED-STUDENT-3',student3],['SEED-STUDENT-1',student1]]) {
	const registration = roster.items.find(row=>row.student.id===studentId && row.status==='confirmed') ??
		(!fixture && (await api('/activities/'+id+'/registrations',{
			token,method:'POST',body:{sessionIds:sessions.map(session=>session.sessionId)},
		})).data.registration);
	assert.equal(registration?.status,'confirmed');
	registrations.push(registration.id);
}
if (!fixture) await change('/transitions',{to:'ongoing'});
if (fixture?.status !== 'completed') {
	await wait(Math.max(0,Date.parse(sessions.at(-1).endsAt)+1000-Date.now()));
	await change('/transitions',{to:'completed'});
}
const attendance = '/manager/attendance-result';
for (const [index,{sessionId}] of sessions.entries()) {
	const sessionPath = attendance+'/activities/'+id+'/sessions/'+sessionId;
	const saved = await api(sessionPath+'?view=attendees',{token:manager});
	if (saved.data.session.listState !== 'missing') {
		assert.deepEqual(saved.data.items.map(row=>row.student.studentNumber),[index===0 ? 'SEED-STUDENT-3' : 'SEED-STUDENT-1']);
		continue;
	}
	const draft = await api(sessionPath+'/previews',{
		token:manager,method:'POST',body:{operation:'create',registrationIds:[registrations[index]]},
	});
	await api(attendance+'/previews/'+draft.data.previewId+'/confirm',{token:manager,method:'POST',
		body:{confirmed:true},headers:{'if-match':draft.etag,'idempotency-key':randomUUID()}});
}
const proposal = await api(proposalPath(id),{token:manager});
const {data:versions} = await api(attendance+'/activities/'+id+'/versions',{token:manager});
console.log('Activity '+id+', sessions '+sessions.map(session=>session.sessionId).join(', ')+', registrations '+registrations.join(', '));
if (versions.items.length === 0) {
	assert.ok(proposal.data.canConfirm,'Proposal blockers: '+JSON.stringify(proposal.data.blockers));
	assert.equal(proposal.data.participantCount,1);
	assert.equal(proposal.data.items.find(item=>item.student.studentNumber==='SEED-STUDENT-3')?.difference,'added');
	assert.equal(proposal.data.items.find(item=>item.student.studentNumber==='SEED-STUDENT-1')?.difference,'unchanged');
	console.log('Ready for manual UC-21 confirmation; only Student 3 meets the mandatory-session requirement');
} else {
	console.log('An official version already exists; reused the fixture without changing published history');
}

const windowPath = '/manager/appeal-windows/SEED-FAC-MCS/20261';
const {data:window} = await api(windowPath,{token:manager});
const priorWindow = window.version === 2 && window.opensAt === '2026-12-12T02:34:57.911Z' &&
	window.closesAt === '2026-12-12T04:34:56.912Z';
if (process.argv.includes('--open-window') && priorWindow) {
	const timeInVietnam = ms=>new Date(ms+7*3600000).toISOString().replace('Z','+07:00');
	const start = Date.now();
	const {data:receipt} = await api(windowPath,{token:manager,method:'PUT',headers:{'idempotency-key':randomUUID()},body:{
		expectedVersion:window.version,opensAt:timeInVietnam(start-60000),closesAt:timeInVietnam(start+4*3600000),
	}});
	console.log('MCS appeal window version '+receipt.current.version+' closes '+receipt.current.closesAt);
} else {
	console.log('MCS appeal window version '+window.version+' closes '+window.closesAt);
}

const {data:recognition} = await api('/requests/filing-options?type=external_recognition',{token:student3});
console.log('Recognition availability '+recognition.availability+'; categories '+(recognition.categories ?? []).map(category=>category.id).join(', '));
const appealQuery = new URLSearchParams({type:'non_activity_score_appeal',semesterId:'20261',policySubjectRef:'assessment:2.4.survey'});
const {data:appeal} = await api('/requests/filing-options?'+appealQuery,{token:student3});
console.log('Survey appeal availability '+appeal.availability+'; blockers '+(appeal.blockerCodes ?? []).join(', '));
await assert.rejects(api('/manager/appeal-windows/SEED-FAC-IT/20261',{token:manager}),error=>[403,404].includes(error.status));
console.log('Manager denied access to the IT appeal window');
const evidenceOptions = '/manager/training-score-evidence/options?kind=non_activity&semesterId=20261&facultyId=';
const {data:evidence} = await api(evidenceOptions+'SEED-FAC-MCS',{token:manager});
assert.ok(evidence.groups.some(group=>group.groupKey==='orientation'));
await assert.rejects(api(evidenceOptions+'SEED-FAC-IT',{token:manager}),error=>[403,404].includes(error.status));
console.log('Orientation entry is available to the Manager for MCS; IT evidence is denied');
