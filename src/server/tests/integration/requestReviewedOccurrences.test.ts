import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';

const connection = process.env.REQUEST_OCCURRENCE_TEST_DATABASE_URL;

test('restricted Managers approve first occurrences and block equivalent cross-source claims', {
	skip:!connection,
}, async t => {
	const url = new URL(connection!);
	assert.equal(url.hostname,'127.0.0.1');
	assert.ok(['15434','15435'].includes(url.port),'Use a disposable local fixture port');
	assert.match(url.pathname,/^\/phase_d_test(?:_[a-z0-9]+)?$/);
	const database = url.pathname.slice(1);
	const owner = new Pool({ connectionString:connection });
	t.after(() => owner.end());
	const migration = await owner.query("SELECT FROM schema_migrations WHERE name='032_request_reviewed_occurrences'");
	assert.equal(migration.rowCount,1);
	const manager = 'SEED-MANAGER', student = 'SEED-STUDENT-3', faculty = 'SEED-FAC-MCS';
	const outsideStudent = 'SEED-STUDENT-2', otherManager = 'D32-OTHER-MANAGER';
	const policyKey = 'hcmus-1028-2020-handbook-v1', interpretationRevision = 'training-policy-config-v1';
	const secret = 'isolated-phase-d-test-signing-key';
	const password = 'isolated-phase-d-test-requests';
	const today = "(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
	const { rows:[origin] } = await owner.query<{ scoped:boolean }>(
		`SELECT relrowsecurity AS scoped FROM pg_class WHERE oid='"TrainingPolicyEvidence"'::regclass`);
	if (origin.scoped) {
		await owner.query('INSERT INTO phase_d_scope.signing_key(secret) VALUES ($1) ON CONFLICT (singleton) DO NOTHING',[randomBytes(32)]);
		const { rows:[scope] } = await owner.query<{ secret:Buffer }>('SELECT secret FROM phase_d_scope.signing_key WHERE singleton');
		assert.ok(Buffer.isBuffer(scope?.secret) && scope.secret.length === 32,'Expected disposable scoring signing key');
		process.env.D3_SCORING_SCOPE_KEY = scope.secret.toString('hex');
		await owner.query(`
			UPDATE "Student" SET faculty_id='${faculty}',major_id=NULL WHERE user_id='${student}';
			INSERT INTO "User"(user_id,email,password_hash,full_name)
				VALUES ('${otherManager}','d32-other@invalid.example','disposable','Other Manager');
			INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
				SELECT '${otherManager}',role_id,'SEED-ADMIN' FROM "Role" WHERE code='manager';
			INSERT INTO "Manager"(user_id) VALUES ('${otherManager}');
			INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
				SELECT '${otherManager}',permission_id,'SEED-ADMIN' FROM "Permission" WHERE code IN ('appeal.review','score.submit')
				ON CONFLICT DO NOTHING;
			INSERT INTO "StudentSemesterFaculty"(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
				VALUES ('${outsideStudent}',20261,'SEED-FAC-IT','D3.2 outside faculty fixture','SEED-ADMIN');
			INSERT INTO "TrainingPolicyEvidence"(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref)
				VALUES ('${student}',20261,'${policyKey}','1.9.seminar','d32-fixture-own','d32-own'),
				       ('${outsideStudent}',20261,'${policyKey}','1.9.seminar','d32-fixture-outside','d32-outside');
		`);
	}
	await owner.query(`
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
	requestUrl.username = 'app_runtime';
 requestUrl.password = process.env.DB_PASSWORD!;
 const requestsPool = runtime.pool;
 assert.equal((await owner.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='phase_c_requests'")).rows[0].rolcanlogin,false);
	const requests = normalRequests(requestsPool,runtime.pool,new FacultyAuthority(office.id),secret);
	const server = createApp({ quiet:true,requests }).listen(0,'127.0.0.1');
	await once(server,'listening');
	t.after(async () => {
		await new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
		await runtime.pool.end();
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
	if (origin.scoped) {
		const contextPath = '/manager/training-score-evidence/assessment-context';
		const assessment = { scope:{ kind:'non_activity',facultyId:faculty,semesterId:'20261' },studentNumber:student,
			facts:{ discipline:'none',disability:false,suspended:false,expelled:false },
			reason:'Scoped assessment fixture',expectedVerifiedAt:null };
		await call(student,contextPath,403,assessment);
		await call(manager,contextPath,403,{ ...assessment,studentNumber:outsideStudent });
		const first = await call(manager,contextPath,200,assessment);
		assert.equal(first.data.verifiedBy,manager);
		await call(manager,contextPath,412,assessment);
		const corrected = await call(manager,contextPath,200,{ ...assessment,
			expectedVerifiedAt:first.data.verifiedAt,facts:{ ...assessment.facts,discipline:'reprimand' } });
		assert.notEqual(corrected.data.verifiedAt,first.data.verifiedAt);
		assert.equal(corrected.data.discipline,'reprimand');
		assert.equal((await owner.query('SELECT count(*)::int AS count FROM "AuditLog" WHERE entity_type=$1',
			['TrainingAssessmentContext'])).rows[0].count,2);
		assert.equal((await runtime.pool.query(`UPDATE "TrainingAssessmentContext" SET discipline='warning'
			WHERE student_user_id=$1 AND semester_id=20261`,[student])).rowCount,0);
		await assert.rejects(runtime.pool.query('SELECT secret FROM phase_d_scope.signing_key'),{ code:'42501' });

		const { bindPrivateScoringScope } = await import('../../src/repositories/PrivateScoringScope.ts');
		const single = new Pool({ connectionString:requestUrl.href,max:1 });
		t.after(() => single.end());
		const firstConnection = await single.connect();
		let session: { pid:number; message:string; mac:string } | undefined;
		const visibility = 'SELECT evidence_ref FROM "TrainingPolicyEvidence" WHERE evidence_ref LIKE \'d32-%\' ORDER BY evidence_ref';
		try {
			await firstConnection.query('BEGIN');
			assert.deepEqual((await firstConnection.query(visibility)).rows,[]);
			assert.equal(await bindPrivateScoringScope(firstConnection,{ operation:'student_subject',actor:student,
				student,semester:'20261' }),true);
			assert.deepEqual((await firstConnection.query(visibility)).rows,[{ evidence_ref:'d32-own' }]);
			session = (await firstConnection.query(`SELECT pg_backend_pid() AS pid,
				current_setting('myhcmus.scoring_scope') AS message, current_setting('myhcmus.scoring_scope_mac') AS mac`)).rows[0];
			const substituted = JSON.stringify({ ...JSON.parse(session!.message),student:outsideStudent });
			await firstConnection.query("SELECT set_config('myhcmus.scoring_scope',$1,true)",[substituted]);
			assert.deepEqual((await firstConnection.query(visibility)).rows,[]);
			assert.equal((await firstConnection.query('SELECT phase_d_score_inventory_reference($1) AS proof',[outsideStudent])).rows[0].proof,null);
   await firstConnection.query("SELECT set_config('myhcmus.scoring_scope','',true),set_config('myhcmus.scoring_scope_mac','',true)");
   assert.deepEqual((await firstConnection.query(visibility)).rows,[]);
   assert.equal((await firstConnection.query('SELECT phase_d_score_inventory_reference($1) AS proof',[student])).rows[0].proof,null);
   assert.equal((await firstConnection.query('SELECT * FROM public.phase_c_owned_score_proof($1)',[student])).rowCount,0);
   assert.equal((await firstConnection.query('SELECT * FROM public.phase_d_approved_request_effects($1,20261)',[student])).rowCount,0);
   assert.equal((await firstConnection.query('SELECT FROM "TrainingAssessmentContext"')).rowCount,0);
   const {bindF7ScoringSubjects}=await import('../../src/repositories/PrivateScoringScope.ts');
   await bindF7ScoringSubjects(firstConnection,[student],'staff_report');
   assert.deepEqual((await firstConnection.query(visibility)).rows,[{evidence_ref:'d32-own'}]);
   assert.equal((await firstConnection.query('SELECT phase_d_score_inventory_reference($1) AS proof',[outsideStudent])).rows[0].proof,null);
   assert.equal((await firstConnection.query('SELECT * FROM public.phase_c_owned_score_proof($1)',[outsideStudent])).rowCount,0);
   assert.equal((await firstConnection.query('SELECT FROM "TrainingAssessmentContext" WHERE student_user_id=$1',[student])).rowCount,1);
   await bindF7ScoringSubjects(firstConnection,[student,outsideStudent],'staff_scoring');
   assert.deepEqual((await firstConnection.query(visibility)).rows,[{evidence_ref:'d32-outside'},{evidence_ref:'d32-own'}]);
   assert.equal((await firstConnection.query('SELECT FROM "TrainingAssessmentContext"')).rowCount,0);
   await firstConnection.query("SELECT set_config('myhcmus.scoring_scope','',true),set_config('myhcmus.scoring_scope_mac','',true)");
   assert.deepEqual((await firstConnection.query(visibility)).rows,[]);
   console.log('PASS: private unsigned, cleared and staff subject scope probes');
			const parallel = await requestsPool.connect();
			try {
				await parallel.query('BEGIN');
				await parallel.query(`SELECT pg_current_xact_id(),set_config('myhcmus.scoring_scope',$1,true),
					set_config('myhcmus.scoring_scope_mac',$2,true)`,[session!.message,session!.mac]);
				assert.deepEqual((await parallel.query(visibility)).rows,[]);
			} finally { await parallel.query('ROLLBACK'); parallel.release(); }
		} finally { await firstConnection.query('ROLLBACK'); firstConnection.release(); }

		const recycled = await single.connect();
		try {
			await recycled.query('BEGIN');
			assert.equal((await recycled.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,session!.pid);
			assert.deepEqual((await recycled.query(visibility)).rows,[]);
			await recycled.query(`SELECT pg_current_xact_id(),set_config('myhcmus.scoring_scope',$1,true),
				set_config('myhcmus.scoring_scope_mac',$2,true)`,[session!.message,session!.mac]);
			assert.deepEqual((await recycled.query(visibility)).rows,[]);
		} finally { await recycled.query('ROLLBACK'); recycled.release(); }
		await assert.rejects(requestsPool.query('SELECT secret FROM phase_d_scope.signing_key'),{ code:'42501' });
	}
	const local = (delta:number) => new Date(Date.now()+7*3600000+delta).toISOString().replace('Z','+07:00');
	if (origin.scoped) {
		await owner.query(`INSERT INTO "FacultyAppealWindow"(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
			VALUES ($1,20261,now()-interval '1 hour',now()+interval '1 hour',$2)`,[faculty,manager]);
	} else {
		await call(manager,'/manager/appeal-windows/'+faculty+'/20261',200,
			{ expectedVersion:0,opensAt:local(-3600000),closesAt:local(3600000) },{ 'Idempotency-Key':randomUUID() },'PUT');
	}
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
	const policySubjectRef = 'achievement:1.9';
	const appeal = await file('non_activity_score_appeal','&semesterId=20261&policySubjectRef='+policySubjectRef,
		{ semesterId:'20261',policySubjectRef,claim:'missing' });
	if (origin.scoped) {
		await call(otherManager,appeal.path+'/review-context',404);
		await call(outsideStudent,'/requests/'+appeal.requestId,404);
		const { rows:[head] } = await owner.query(`SELECT h.version,h.current_revision AS revision,
			a.assignment_id::text AS assignment FROM "ManagedRequest" h JOIN "ManagedRequestAssignment" a USING(request_id)
			WHERE h.request_id=$1 AND a.ended_at IS NULL`,[appeal.requestId.slice(2)]);
		const { bindPrivateScoringScope } = await import('../../src/repositories/PrivateScoringScope.ts');
		const client = await requestsPool.connect();
		try {
			await client.query('BEGIN');
			const scoped = { operation:'request_read',actor:manager,student,semester:'20261',
				request:appeal.requestId.slice(2),assignment:head.assignment,version:head.version,revision:head.revision } as const;
			assert.equal(await bindPrivateScoringScope(client,{ ...scoped,actor:otherManager }),false);
			assert.equal(await bindPrivateScoringScope(client,{ ...scoped,student:outsideStudent }),false);
			assert.equal(await bindPrivateScoringScope(client,{ ...scoped,revision:head.revision+1 }),false);
			assert.equal(await bindPrivateScoringScope(client,scoped),true);
		} finally { await client.query('ROLLBACK'); client.release(); }
		await owner.query(`CREATE POLICY d32_hide_proof ON "TrainingPolicyEvidence" AS RESTRICTIVE
			FOR SELECT TO app_runtime USING (evidence_ref <> 'd32-own')`);
		const hidden = await call(manager,appeal.path+'/review-context',200);
		assert.equal(hidden.data.decisionToken,undefined);
		await owner.query('DROP POLICY d32_hide_proof ON "TrainingPolicyEvidence"');
	}
	const appealContext = await call(manager,appeal.path+'/review-context',200);
	assert.equal(appealContext.data.effectiveRecord.state,'missing');
	const rule = { policyKey,ruleKey:'1.9.seminar' };
	const reference = 'Fixture university / seminar attendance 2026-001';
	const approval = { action:'approve',type:'non_activity_score_appeal',decisionToken:appealContext.data.decisionToken,
		verificationBasis:'Issuer letter establishes a first occurrence',evidenceIds:[appeal.evidenceId],
		recordChange:{ operation:'record_missing',value:{ kind:'rule',rule },
			occurrenceBasis:'Verified issuer letter',occurrenceReference:reference } };
	assert.equal((await owner.query('SELECT FROM "TrainingEvidenceState" WHERE student_user_id=$1',[student])).rowCount,0);
	const appealHeaders = writing(appealContext.etag);
	if (origin.scoped) {
		await owner.query(`CREATE FUNCTION d32_test_failure() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN RAISE EXCEPTION 'Disposable scoring rollback fixture'; END $$;
			CREATE TRIGGER d32_test_failure BEFORE INSERT ON "RequestReplayReceipt"
			FOR EACH ROW WHEN (NEW.operation='approve') EXECUTE FUNCTION d32_test_failure()`);
		await call(manager,appeal.path+'/actions',500,approval,appealHeaders);
		assert.equal((await owner.query('SELECT FROM "TrainingEvidenceState" WHERE student_user_id=$1',[student])).rowCount,0);
		assert.equal((await owner.query("SELECT FROM \"TrainingPolicyEvidence\" WHERE evidence_ref LIKE 'function7-review:%'")).rowCount,0);
		await owner.query('DROP TRIGGER d32_test_failure ON "RequestReplayReceipt"; DROP FUNCTION d32_test_failure()');
	}
	assert.equal((await call(manager,appeal.path+'/actions',200,approval,appealHeaders)).data.current.status,'approved');
	assert.equal((await call(manager,appeal.path+'/actions',200,approval,appealHeaders)).data.replayed,true);

	const recognition = await file('external_recognition','',{ subject:'First external achievement submitted for recognition' });
	const context = await call(manager,recognition.path+'/review-context',200);
	assert.ok(context.data.decisionToken);
	const recognitionApproval = { action:'approve',type:'external_recognition',decisionToken:context.data.decisionToken,
		verificationBasis:'Verified the submitted issuer letter',evidenceIds:[recognition.evidenceId],rule,
		ruleSelectionBasis:'The letter verifies seminar participation',entitlementBasis:'One issuer reference per achievement',
		occurrenceVerification:{ occurredAt:new Date(Date.now()-3600000).toISOString(),verificationBasis:'Issuer date and reference',
			sourceReference:reference.toUpperCase().replace('university'.toUpperCase(),'UNIVERSITY  ') } };
	await call(manager,recognition.path+'/actions',409,recognitionApproval,writing(context.etag));
	assert.equal((await owner.query('SELECT FROM "Recognition" WHERE student_user_id=$1',[student])).rowCount,0);
	const approved = { ...recognitionApproval,occurrenceVerification:{
		...recognitionApproval.occurrenceVerification,sourceReference:'Fixture university / seminar attendance 2026-002',
	} };
	const recognitionHeaders = writing(context.etag);
	assert.equal((await call(manager,recognition.path+'/actions',200,approved,recognitionHeaders)).data.current.status,'approved');
	assert.equal((await call(manager,recognition.path+'/actions',200,approved,recognitionHeaders)).data.replayed,true);
	assert.equal((await owner.query('SELECT FROM "Recognition" WHERE student_user_id=$1',[student])).rowCount,1);
	assert.equal((await owner.query('SELECT FROM "TrainingEvidenceState" WHERE student_user_id=$1',[student])).rowCount,1);
	const equivalentEntry = await call(manager,'/manager/training-score-evidence/previews',201,{
		scope:{ kind:'non_activity',facultyId:faculty,semesterId:'20261' },
		rows:[{ studentNumber:student,groupKey:'1.9',sourceReference:'FIXTURE UNIVERSITY  /  SEMINAR ATTENDANCE 2026-002',
			reason:'Matched the verified issuer letter',value:{ kind:'rule',ruleKey:rule.ruleKey } }],
	});
	assert.equal(equivalentEntry.data.items[0].disposition,'conflict',JSON.stringify(equivalentEntry.data.items));
	assert.equal(equivalentEntry.data.items[0].issues[0].code,'CONFLICTING_EVIDENCE');

	const competingAppeal = await file('non_activity_score_appeal','&semesterId=20261&policySubjectRef='+policySubjectRef,
		{ semesterId:'20261',policySubjectRef,claim:'missing' });
	const competingRecognition = await file('external_recognition','',{ subject:'Another external achievement' });
	const competingAppealContext = await call(manager,competingAppeal.path+'/review-context',200);
	const competingRecognitionContext = await call(manager,competingRecognition.path+'/review-context',200);
	const sharedReference = 'Fixture university / seminar attendance 2026-003';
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
 if (origin.scoped) {
  const { bindF7ScoringSubjects }=await import('../../src/repositories/PrivateScoringScope.ts');
  const db=await requestsPool.connect();
  try {
   await db.query('BEGIN');
   assert.equal((await db.query('SELECT * FROM public.phase_d_approved_request_effects($1,20261)',[student])).rowCount,0);
   await bindF7ScoringSubjects(db,[outsideStudent],'staff_report');
   assert.equal((await db.query('SELECT * FROM public.phase_d_approved_request_effects($1,20261)',[student])).rowCount,0);
   await bindF7ScoringSubjects(db,[student],'staff_report');
   assert.equal((await db.query('SELECT * FROM public.phase_d_approved_request_effects($1,20261)',[student])).rowCount,3);
   // Synthetic authorized IDs only exercise the bounded batch claim format, not authorization or bulk import throughput.
   const batch=[student,...Array.from({length:200},(_,i)=>'s5-synthetic-scope-id-'+i)];
   await bindF7ScoringSubjects(db,batch,'staff_scoring');
   assert.ok((await db.query("SELECT octet_length(current_setting('myhcmus.scoring_scope')) AS size")).rows[0].size>2048);
   assert.equal((await db.query('SELECT $1=ANY(public.phase_d_read_subjects()) AS allowed',[student])).rows[0].allowed,true);
   assert.equal((await db.query('SELECT $1=ANY(public.phase_d_read_subjects()) AS allowed',[outsideStudent])).rows[0].allowed,false);
   const {rows:[signed]}=await db.query("SELECT current_setting('myhcmus.scoring_scope') AS message");
   const altered=JSON.stringify({...JSON.parse(signed.message),students:[outsideStudent]});
   await db.query("SELECT set_config('myhcmus.scoring_scope',$1,true)",[altered]);
   assert.equal((await db.query('SELECT cardinality(public.phase_d_read_subjects()) AS n')).rows[0].n,0);
   console.log('PASS: populated approved-effect projection and signed batch subject checks');
  } finally { await db.query('ROLLBACK'); db.release(); }
 }
	if (origin.scoped) {
		const gpaRef = 'assessment:gpa';
		const gpa = await file('non_activity_score_appeal','&semesterId=20261&policySubjectRef='+gpaRef,
			{ semesterId:'20261',policySubjectRef:gpaRef,claim:'missing' });
		const gpaContext = await call(manager,gpa.path+'/review-context',200);
		await call(manager,gpa.path+'/actions',200,{ ...approval,decisionToken:gpaContext.data.decisionToken,
			evidenceIds:[gpa.evidenceId],recordChange:{ operation:'record_missing',
				value:{ kind:'rule',rule:{ policyKey,ruleKey:'1.2.gpa-6.5' },requestedPoints:7 } } },writing(gpaContext.etag));
		const score = await call(student,'/training-scores/me/policy-summary?semesterId=20261',200);
		assert.equal(score.data.total,22,JSON.stringify(score.data));
		assert.equal(score.data.reasonCodes.includes('evidence_reader_incomplete'),false);
		const { rows:[record] } = await owner.query(`SELECT record_id FROM "TrainingEvidenceState"
			WHERE student_user_id=$1 AND occurrence_ref=$2`,[student,
			(await import('../../src/services/TrainingPolicyOccurrence.ts')).reviewedOccurrenceRef(reference)]);
		const selected = 'occurrence:'+record.record_id;
		const revoke = await file('non_activity_score_appeal','&semesterId=20261&policySubjectRef='+selected,
			{ semesterId:'20261',policySubjectRef:selected,claim:'revoke' });
		const current = await call(manager,revoke.path+'/review-context',200);
		assert.equal(current.data.effectiveRecord.state,'recorded');
		await call(manager,revoke.path+'/actions',200,{ ...approval,decisionToken:current.data.decisionToken,
			evidenceIds:[revoke.evidenceId],recordChange:{ operation:'revoke' } },writing(current.etag));
		assert.equal((await owner.query(`SELECT e.effect_status FROM "TrainingEvidenceEvent" e
			JOIN "TrainingEvidenceState" s ON (s.record_id,s.current_revision)=(e.record_id,e.revision)
			WHERE s.record_id=$1`,[record.record_id])).rows[0].effect_status,'revoked');
	}
});
