import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';

const connection = process.env.REQUEST_OCCURRENCE_TEST_DATABASE_URL;

test('restricted Managers approve first occurrences and block equivalent cross-source claims', {
	skip:!connection,
}, async t => {
	const url = new URL(connection!);
	assert.deepEqual([url.hostname,url.port],['127.0.0.1','15434']);
	assert.match(url.pathname,/^\/phase_d_test(?:_[a-z0-9]+)?$/);
	const database = url.pathname.slice(1);
	const owner = new Pool({ connectionString:connection });
	t.after(() => owner.end());
	const migration = await owner.query("SELECT FROM schema_migrations WHERE name='032_request_reviewed_occurrences'");
	assert.equal(migration.rowCount,1);
	const manager = 'SEED-MANAGER', student = 'SEED-STUDENT-3', faculty = 'SEED-FAC-MCS';
	const policyKey = 'hcmus-1028-2020-v1', interpretationRevision = 'function7-v2.2';
	const secret = 'isolated-phase-d-test-signing-key';
	const password = 'isolated-phase-d-test-requests';
	const today = "(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
	await owner.query(`
		ALTER ROLE phase_c_requests LOGIN PASSWORD '${password}';
		UPDATE "Semester" SET starts_at=${today}-2,ends_at=${today}+5 WHERE semester_id=20261;
		UPDATE "ScoringPolicyVersion" SET activation_at=now()-interval '30 days',activated_at=now()-interval '30 days' WHERE policy_version_id=1;
		UPDATE "OrganizationMember" SET starts_at=now()-interval '1 day' WHERE user_id='${manager}';
		INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
		SELECT '${manager}',permission_id,'SEED-ADMIN' FROM "Permission"
		WHERE code IN ('activity.manage','attendance.record','score.submit','appeal.review','appeal.window.manage') ON CONFLICT DO NOTHING;
		INSERT INTO "ManagerFaculty" (manager_user_id,faculty_id,assigned_by_user_id,source_ref)
			VALUES ('${manager}','${faculty}','SEED-ADMIN','Phase D test');
		INSERT INTO "StudentSemesterFaculty" (student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
			VALUES ('${student}',20261,'${faculty}','Phase D test','SEED-ADMIN');
		INSERT INTO "SemesterTrainingPolicy" VALUES (20261,'${policyKey}','${interpretationRevision}','SEED-ADMIN',
			'Phase D fixture approval','Phase D fixture publication',now()-interval '5 days',now()-interval '4 days');
	`);
	const { rows:[office] } = await owner.query<{ id:string }>(`SELECT organization_id::text AS id FROM "Organization"
		WHERE type='student_affairs_office' AND is_active`);
	Object.assign(process.env,{
		DB_HOST:url.hostname,DB_PORT:url.port,DB_NAME:database,DB_USER:'app_runtime',DB_PASSWORD:process.env.REQUEST_OCCURRENCE_TEST_RUNTIME_PASSWORD,
		AI_DB_HOST:url.hostname,AI_DB_PORT:url.port,AI_DB_NAME:database,JWT_SECRET:secret,STUDENT_AFFAIRS_OFFICE_ID:office.id,
	});
	const { createApp } = await import('../../src/app.ts');
	const { default:runtime } = await import('../../src/connections/db.ts');
	const { FacultyAuthority } = await import('../../src/services/FacultyAuthority.ts');
	const { normalRequests } = await import('../../src/services/NormalRequests.ts');
	const requestUrl = new URL(url);
	requestUrl.username = 'phase_c_requests';
	requestUrl.password = password;
	const requestsPool = new Pool({ connectionString:requestUrl.href });
	const requests = normalRequests(requestsPool,runtime.pool,new FacultyAuthority(office.id),secret);
	const server = createApp({ quiet:true,requests }).listen(0,'127.0.0.1');
	await once(server,'listening');
	t.after(async () => {
		await new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
		await Promise.all([requestsPool.end(),runtime.pool.end()]);
	});
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('Missing HTTP address');
	const base = `http://127.0.0.1:${address.port}/api/v1`;
	const auth = (actor:string) => ({ Authorization:'Bearer '+jwt.sign({ sub:actor },secret) });
	async function call(actor:string,path:string,status:number | number[],body?:unknown,headers:Record<string,string> = {},method = body === undefined ? 'GET' : 'POST') {
		const response = await fetch(base+path,{ method,headers:{ ...auth(actor),...headers,
			...(body !== undefined && { 'Content-Type':'application/json' }) },body:body === undefined ? undefined : JSON.stringify(body) });
		const result = await response.json();
		assert.ok([status].flat().includes(response.status),`${method} ${path} returned ${response.status}: ${JSON.stringify(result)}`);
		return { status:response.status,data:result.data,etag:response.headers.get('etag') ?? '' };
	}
	const writing = (etag:string,key = randomUUID()) => ({ 'If-Match':etag,'Idempotency-Key':key });
	const local = (delta:number) => new Date(Date.now()+7*3600000+delta).toISOString().replace('Z','+07:00');
	await call(manager,'/manager/appeal-windows/'+faculty+'/20261',200,
		{ expectedVersion:0,opensAt:local(-3600000),closesAt:local(3600000) },{ 'Idempotency-Key':randomUUID() },'PUT');
	async function file(type:string,query:string,fields:object) {
		const options = await call(student,'/requests/filing-options?type='+type+query,200);
		const key = randomUUID();
		const form = new FormData();
		form.set('operation','create');
		form.set('draftKey',key);
		form.set('file',new Blob(['%PDF-1.4\n% Phase D\n%%EOF\n'],{ type:'application/pdf' }),'proof.pdf');
		const staged = await fetch(base+'/requests/evidence-uploads',{ method:'POST',body:form,
			headers:{ ...auth(student),'Idempotency-Key':key } });
		const upload = await staged.json();
		assert.equal(staged.status,201,JSON.stringify(upload));
		const filed = await call(student,'/requests',201,{
			type,draftKey:key,contextToken:options.data.contextToken,description:'Verified scoring evidence',
			uploadHandles:[upload.data.original.handle],...(options.data.categories && { categoryCode:options.data.categories[0].id }),...fields,
		},{ 'Idempotency-Key':key });
		const requestId:string = filed.data.original.requestId;
		const path = '/manager/appeals/'+requestId;
		const opening = await call(manager,path+'/review-context?view=open',200);
		const opened = await call(manager,path+'/open',200,{ open:true },writing(opening.etag));
		return { requestId,path,evidenceId:opened.data.detail.revisions[0].evidence[0].evidenceId as string };
	}
	const policySubjectRef = 'achievement:1.3.1.participation';
	const appeal = await file('non_activity_score_appeal','&semesterId=20261&policySubjectRef='+policySubjectRef,
		{ semesterId:'20261',policySubjectRef,claim:'missing' });
	const appealContext = await call(manager,appeal.path+'/review-context',200);
	assert.equal(appealContext.data.effectiveRecord.state,'missing');
	const rule = { policyKey,ruleKey:'1.3.1.participation' };
	const reference = 'Fixture university / research award 2026-001';
	const approval = { action:'approve',type:'non_activity_score_appeal',decisionToken:appealContext.data.decisionToken,
		verificationBasis:'Issuer letter establishes a first award',evidenceIds:[appeal.evidenceId],
		recordChange:{ operation:'record_missing',value:{ kind:'rule',rule },
			occurrenceBasis:'Verified issuer letter',occurrenceReference:reference } };
	assert.equal((await owner.query('SELECT FROM "TrainingEvidenceState" WHERE student_user_id=$1',[student])).rowCount,0);
	const appealHeaders = writing(appealContext.etag);
	assert.equal((await call(manager,appeal.path+'/actions',200,approval,appealHeaders)).data.current.status,'approved');
	assert.equal((await call(manager,appeal.path+'/actions',200,approval,appealHeaders)).data.replayed,true);

	const recognition = await file('external_recognition','',{ subject:'First external achievement submitted for recognition' });
	const context = await call(manager,recognition.path+'/review-context',200);
	assert.ok(context.data.decisionToken);
	const recognitionApproval = { action:'approve',type:'external_recognition',decisionToken:context.data.decisionToken,
		verificationBasis:'Verified the submitted issuer letter',evidenceIds:[recognition.evidenceId],rule,
		ruleSelectionBasis:'The letter verifies research participation',entitlementBasis:'One issuer reference per achievement',
		occurrenceVerification:{ occurredAt:new Date(Date.now()-3600000).toISOString(),verificationBasis:'Issuer date and reference',
			sourceReference:reference.toUpperCase().replace('university'.toUpperCase(),'UNIVERSITY  ') } };
	await call(manager,recognition.path+'/actions',409,recognitionApproval,writing(context.etag));
	assert.equal((await owner.query('SELECT FROM "Recognition" WHERE student_user_id=$1',[student])).rowCount,0);
	const approved = { ...recognitionApproval,occurrenceVerification:{
		...recognitionApproval.occurrenceVerification,sourceReference:'Fixture university / research award 2026-002',
	} };
	const recognitionHeaders = writing(context.etag);
	assert.equal((await call(manager,recognition.path+'/actions',200,approved,recognitionHeaders)).data.current.status,'approved');
	assert.equal((await call(manager,recognition.path+'/actions',200,approved,recognitionHeaders)).data.replayed,true);
	assert.equal((await owner.query('SELECT FROM "Recognition" WHERE student_user_id=$1',[student])).rowCount,1);
	assert.equal((await owner.query('SELECT FROM "TrainingEvidenceState" WHERE student_user_id=$1',[student])).rowCount,1);

	const competingAppeal = await file('non_activity_score_appeal','&semesterId=20261&policySubjectRef='+policySubjectRef,
		{ semesterId:'20261',policySubjectRef,claim:'missing' });
	const competingRecognition = await file('external_recognition','',{ subject:'Another external achievement' });
	const competingAppealContext = await call(manager,competingAppeal.path+'/review-context',200);
	const competingRecognitionContext = await call(manager,competingRecognition.path+'/review-context',200);
	const sharedReference = 'Fixture university / research award 2026-003';
	const race = await Promise.all([
		call(manager,competingAppeal.path+'/actions',[200,409],{ ...approval,
			decisionToken:competingAppealContext.data.decisionToken,evidenceIds:[competingAppeal.evidenceId],
			recordChange:{ ...approval.recordChange,occurrenceReference:sharedReference },
		},writing(competingAppealContext.etag)),
		call(manager,competingRecognition.path+'/actions',[200,409],{ ...approved,
			decisionToken:competingRecognitionContext.data.decisionToken,evidenceIds:[competingRecognition.evidenceId],
			occurrenceVerification:{ ...approved.occurrenceVerification,sourceReference:sharedReference },
		},writing(competingRecognitionContext.etag)),
	]);
	assert.deepEqual(race.map(result => result.status).sort(),[200,409]);
	const decisions = await owner.query(`SELECT FROM "ManagedRequestDecision" WHERE request_id=ANY($1::bigint[])
		AND outcome='approved' AND reviewer_id=$2 AND effect_ref IS NOT NULL AND basis->'evidenceIds' IS NOT NULL`,
		[[appeal,recognition,competingAppeal,competingRecognition].map(({ requestId }) => {
			assert.match(requestId,/^m-\d+$/);
			return requestId.slice(2);
		}),manager]);
	assert.equal(decisions.rowCount,3);
});
