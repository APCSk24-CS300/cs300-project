import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';

const connection = process.env.PHASE_C_TEST_DATABASE_URL;

test('Phase C normal routes use restricted accounts for publication, manual evidence, Requests and cleanup', {
	skip:!connection,
}, async t => {
	const url = new URL(connection!);
	assert.deepEqual([url.hostname,url.port],['127.0.0.1','15434']);
	assert.match(url.pathname,/^\/(?:myHCMUS|phase_c_test_[a-z0-9]+)$/);
	const database = url.pathname.slice(1);
	const admin = new Pool({ connectionString:connection });
	t.after(() => admin.end());
	const password = 'isolated-phase-c-only';
	await admin.query(`
		UPDATE "Semester" SET starts_at=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-2,
			ends_at=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+15 WHERE semester_id=20261;
		UPDATE "OrganizationMember" SET starts_at=now()-interval '1 day'
			WHERE user_id='SEED-MANAGER' AND organization_id IN (SELECT organization_id FROM "Organization" WHERE type='student_affairs_office');
		INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
			SELECT 'SEED-MANAGER',permission_id,'SEED-ADMIN' FROM "Permission" WHERE code='appeal.window.manage'
			ON CONFLICT DO NOTHING;
	`);
	const { rows:[office] } = await admin.query<{ id:string }>(`SELECT organization_id::text AS id FROM "Organization"
		WHERE type='student_affairs_office' AND is_active`);
	const secret = 'phase-c-isolated-signing-secret';
	Object.assign(process.env,{
		DB_HOST:url.hostname,DB_PORT:url.port,DB_NAME:database,DB_USER:'app_runtime',DB_PASSWORD:process.env.PHASE_C_TEST_RUNTIME_PASSWORD,
		AI_DB_HOST:url.hostname,AI_DB_PORT:url.port,AI_DB_NAME:database,JWT_SECRET:secret,STUDENT_AFFAIRS_OFFICE_ID:office.id,
		PHASE_C_PUBLISHER_ENABLED:'true',PHASE_C_REQUESTS_ENABLED:'true',
		PHASE_C_APPROVED_POLICIES:JSON.stringify([{
			policyKey:'hcmus-1028-2020-handbook-v1',interpretationRevision:'training-policy-config-v1',approvalRef:'synthetic-approval',
			approvedBy:'SEED-ADMIN',approvedAt:'2025-01-01T00:00:00Z',applicableFromSemesterId:'20261',
		}]),
	});
	delete process.env.PHASE_C_PUBLISHER_PASSWORD;
 delete process.env.PHASE_C_REQUESTS_PASSWORD;
	// Scoped scoring is enabled by the full numbered fixture.
	await admin.query('INSERT INTO phase_d_scope.signing_key(secret) VALUES ($1) ON CONFLICT (singleton) DO NOTHING',[randomBytes(32)]);
	const { rows:[scope] } = await admin.query<{ secret:Buffer }>('SELECT secret FROM phase_d_scope.signing_key WHERE singleton');
	assert.ok(Buffer.isBuffer(scope?.secret) && scope.secret.length === 32,'Expected disposable scoring signing key');
	process.env.D3_SCORING_SCOPE_KEY = scope.secret.toString('hex');
	const { createApp } = await import('../../src/app.ts');
	const { closePhaseCConnections,requestRuntime,verifyRestrictedRuntime } = await import('../../src/connections/phaseC.ts');
	const { default: runtime } = await import('../../src/connections/db.ts');
	assert.equal((await runtime.pool.query('SELECT session_user AS role')).rows[0].role,'app_runtime');
	assert.equal((await admin.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='phase_c_publisher'")).rows[0].rolcanlogin,false);
	assert.equal(process.env.PHASE_C_PUBLISHER_PASSWORD,undefined);
 assert.equal(requestRuntime!.ownedScorePool,runtime.pool);
 assert.equal((await admin.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='phase_c_requests'")).rows[0].rolcanlogin,false);
	const verifiedRestrictedRuntime = await verifyRestrictedRuntime();
	assert.equal(verifiedRestrictedRuntime,true);
	const server = createApp({ quiet:true,verifiedRestrictedRuntime }).listen(0,'127.0.0.1');
	await once(server,'listening');
	t.after(async () => {
		await new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
		await Promise.all([closePhaseCConnections(),runtime.pool.end()]);
	});
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('Missing test server address');
	const base = `http://127.0.0.1:${address.port}/api/v1`;
	const administrator = 'SEED-ADMIN', manager = 'SEED-MANAGER', student = 'SEED-STUDENT-1', other = 'SEED-STUDENT-2';
	const faculty = 'SEED-FAC-MCS';
	const as = (actor: string) => ({ Authorization:'Bearer '+jwt.sign({ sub:actor },secret) });
	async function json(actor: string, path: string, status: number, method = 'GET', body?: unknown, headers = {}) {
		const response = await fetch(base+path,{ method, headers:{ ...as(actor), ...headers, ...(body !== undefined && { 'Content-Type':'application/json' }) },
			body:body === undefined ? undefined : JSON.stringify(body) });
		const result = await response.json();
		assert.equal(response.status,status,`${method} ${path}: ${JSON.stringify(result)}`);
		return { data:result.data, etag:response.headers.get('etag') ?? '' };
	}
	const assignment = '/admin/training-authority/manager-faculties/'+manager+'/'+faculty;
	const roster = '/admin/training-authority/semesters/20261/roster';
	const policy = '/admin/training-authority/semesters/20261/policy';
	const window = '/manager/appeal-windows/'+faculty+'/20261';
	await json(manager,roster,403,'POST',{ reason:'Unauthorized' });
	await json(manager,assignment,403,'PUT',{ action:'grant',expectedRevision:0,reason:'Unauthorized' });
	await json(manager,policy,403,'POST',{ reason:'Unauthorized',publicationRef:'unauthorized' });
	await json(student,roster,403,'POST',{ reason:'Unauthorized' });
	await json(administrator,assignment,200,'PUT',{ action:'grant',expectedRevision:0,reason:'Roster role' });
	assert.equal((await json(administrator,roster,200,'POST',{ reason:'Certify current roster' })).data.certifiedCount,3);
	await json(administrator,roster,409,'POST',{ reason:'Second bulk attempt' });
	await json(administrator,assignment,412,'PUT',{ action:'revoke',expectedRevision:0,reason:'Stale revision' });
	await json(administrator,policy,200,'POST',{ reason:'Publish verified policy',publicationRef:'synthetic-publication' });
	await json(administrator,policy,409,'POST',{ reason:'Rebinding prohibited',publicationRef:'repeat' });
	const audit = await admin.query(`SELECT action,count(*)::int AS n FROM "AuditLog"
		WHERE actor_user_id=$1 AND action IN ('faculty.assignment.grant','faculty.membership.certify','training_policy.publish')
		GROUP BY action ORDER BY action`,[administrator]);
	assert.deepEqual(audit.rows,[{ action:'faculty.assignment.grant',n:1 },{ action:'faculty.membership.certify',n:3 },
		{ action:'training_policy.publish',n:1 }]);
	// Normal runtime must not gain destructive or policy history writes.
	for (const table of ['ManagerFaculty','StudentSemesterFaculty','SemesterTrainingPolicy']) {
		await assert.rejects(runtime.pool.query(`DELETE FROM "${table}" WHERE false`),{ code:'42501' });
	}
	await assert.rejects(runtime.pool.query('UPDATE "SemesterTrainingPolicy" SET publication_ref=publication_ref WHERE false'),{ code:'42501' });
	await assert.rejects(runtime.pool.query('UPDATE "Semester" SET semester_id=semester_id WHERE false'),{ code:'42501' });
	const activity = 'MOCK-a_orientation_2026';
	const { rows:[session] } = await admin.query<{ id:string }>(`
		UPDATE "ActivitySchedule" SET starts_at=now()-interval '3 hours',ends_at=now()-interval '2 hours',is_mandatory=true
		WHERE activity_id=$1 RETURNING schedule_id::text AS id`,[activity]);
	await admin.query('UPDATE "Activity" SET status=\'completed\' WHERE activity_id=$1',[activity]);
	await admin.query(`INSERT INTO "ActivityManage"(activity_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[activity,manager]);
	await admin.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
		VALUES($2,'Activity',$1,'activity.transition','Synthetic completion','{"status":"ongoing"}',
			jsonb_build_object('status','completed','completedAt',now()-interval '1 hour'))`,[activity,manager]);
	await admin.query(`INSERT INTO "ActivityTrainingPolicy"
		(activity_id,semester_id,policy_key,interpretation_revision,mode,approved_by_user_id,approval_ref,publication_ref,approved_at,published_at)
		SELECT $1,semester_id,policy_key,interpretation_revision,'participation_only',$2,'fixture-selection','fixture-binding',now(),now()
		FROM "SemesterTrainingPolicy" WHERE semester_id=20261`,[activity,manager]);
	const { rows:[registration] } = await admin.query<{ id:string }>(`INSERT INTO "Registration"
		(activity_id,user_id,attempt_number,status,registered_at,confirmed_at)
		VALUES($1,$2,1,'confirmed',now()-interval '5 hours',now()-interval '5 hours')
		RETURNING registration_id::text AS id`,[activity,student]);
	await admin.query('INSERT INTO "RegistrationSession"(activity_id,registration_id,schedule_id) VALUES($1,$2,$3)',[activity,registration.id,session.id]);
	const attendancePath = '/manager/attendance-result/activities/'+activity;
	const attendanceDraft = await json(manager,attendancePath+'/sessions/'+session.id+'/previews',201,'POST',
		{ operation:'create',registrationIds:[registration.id] });
	await json(manager,'/manager/attendance-result/previews/'+attendanceDraft.data.previewId+'/confirm',200,'POST',
		{ confirmed:true },{ 'If-Match':attendanceDraft.etag });
	const proposal = await json(manager,attendancePath+'/proposal',200);
	assert.equal(proposal.data.canConfirm,true);
	await json(manager,attendancePath+'/versions',200,'POST',{ confirmed:true },{ 'If-Match':proposal.etag });
	assert.equal((await admin.query('SELECT count(*) FROM "ParticipationListVersion" WHERE activity_id=$1',[activity])).rows[0].count,'1');
	assert.equal((await admin.query('SELECT count(*) FROM "TrainingScore" WHERE participation_id IS NOT NULL')).rows[0].count,'0');
	await json(student,'/participation/me',200);
	await admin.query(`INSERT INTO "Registration"(activity_id,user_id,attempt_number,status,registered_at,decided_at,decided_by_user_id)
		SELECT $1,$2,2,'cancelled',starts_at-interval '1 hour',starts_at,$3 FROM "ActivitySchedule" WHERE schedule_id=$4`,
		[activity,student,manager,session.id]);
	const ambiguous = await json(manager,attendancePath+'/proposal',200);
	assert.equal(ambiguous.data.canConfirm,false);
	assert.ok(ambiguous.data.blockers.includes('REGISTRATION_EVIDENCE_UNAVAILABLE'));
	const local = (delta: number) => new Date(Date.now()+7*3600000+delta).toISOString().replace('Z','+07:00');
	await json(manager,window,200,'PUT',{ expectedVersion:0,opensAt:local(-3600000),closesAt:local(3600000) },{ 'Idempotency-Key':'test-window' });
	await json(administrator,window,403);

	const preview = await json(manager,'/manager/training-score-evidence/previews',201,'POST',{
		scope:{ kind:'non_activity',facultyId:faculty,semesterId:'20261' },
		rows:[{ studentNumber:student,groupKey:'gpa',reason:'Verified semester GPA fixture',value:{ kind:'measurement',measurement:6.5 } }],
	});
	assert.equal(preview.data.items[0].disposition,'ready');
	const recorded = await json(manager,'/manager/training-score-evidence/previews/'+preview.data.previewId+'/confirm',200,'POST',
		{ confirmedRowIds:['1'] },{ 'If-Match':preview.etag,'Idempotency-Key':'test-academic' });
	assert.equal(recorded.data.items[0].record.rawPoints,'7');
	assert.equal((await runtime.pool.query('SELECT * FROM public.phase_c_owned_score_proof($1)',[student])).rowCount,0);
 const proofDb=await runtime.pool.connect();
 try {
  await proofDb.query('BEGIN');
  const {bindPrivateScoringScope}=await import('../../src/repositories/PrivateScoringScope.ts');
  assert.equal(await bindPrivateScoringScope(proofDb,{operation:'owned_score',actor:student,student,semester:null}),true);
  const proof=await proofDb.query('SELECT * FROM public.phase_c_owned_score_proof($1)',[student]);
  assert.deepEqual(proof.rows,[{ evidence_count:'1',approved_request_exists:false }]);
 } finally { await proofDb.query('ROLLBACK'); proofDb.release(); }
	await json(student,'/training-scores/me/policy-summary?semesterId=20261',200);
	const scoped = await admin.connect();
	try {
		await scoped.query('BEGIN');
		await scoped.query(`CREATE POLICY phase_c_test_hidden_state ON "TrainingEvidenceState" AS RESTRICTIVE
			FOR SELECT TO app_runtime USING (false)`);
		await scoped.query('SET LOCAL ROLE app_runtime');
		const { readOwnedTrainingPolicySnapshot } = await import('../../src/repositories/OwnedTrainingPolicyScoreRepository.ts');
		const incomplete = await readOwnedTrainingPolicySnapshot(scoped,student,'20261');
		assert.ok(incomplete.unavailable.includes('evidence_reader_incomplete'));
		assert.deepEqual(incomplete.evidence,[]);
	} finally { await scoped.query('ROLLBACK'); scoped.release(); }

	const options = await json(student,'/requests/filing-options?type=external_recognition',200);
	const category = options.data.categories[0].id;
	const staged = async (draft: string) => {
		const form = new FormData();
		form.set('operation','create');
		form.set('draftKey',draft);
		form.set('file',new Blob(['%PDF-1.4\n% Fixture\n%%EOF\n'],{ type:'application/pdf' }),'fixture.pdf');
		const response = await fetch(base+'/requests/evidence-uploads',{ method:'POST',body:form,
			headers:{ ...as(student),'Idempotency-Key':draft } });
		const result = await response.json();
		assert.equal(response.status,201,JSON.stringify(result));
		return result.data.original.handle;
	};
	const handle = await staged('submitted-fixture');
 const { bindSharedEvidenceScope }=await import('../../src/repositories/PrivateScoringScope.ts');
 const stageProbe=await runtime.pool.connect();
 try {
  await stageProbe.query('BEGIN');
  await stageProbe.query("SELECT set_config('myhcmus.request_stage_owner',$1,true)",[student]);
  assert.equal((await stageProbe.query('SELECT payload FROM "RequestEvidenceStage" WHERE handle=$1',[handle])).rowCount,0);
  await stageProbe.query("SELECT set_config('myhcmus.scoring_scope','{}',true),set_config('myhcmus.scoring_scope_mac',repeat('0',64),true)");
  assert.equal((await stageProbe.query('SELECT payload FROM "RequestEvidenceStage" WHERE handle=$1',[handle])).rowCount,0);
  assert.equal(await bindSharedEvidenceScope(stageProbe,{operation:'evidence_stage',actor:other}),true);
  assert.equal((await stageProbe.query('SELECT payload FROM "RequestEvidenceStage" WHERE handle=$1',[handle])).rowCount,0);
  assert.equal(await bindSharedEvidenceScope(stageProbe,{operation:'evidence_stage',actor:student}),true);
  assert.equal((await stageProbe.query('SELECT payload FROM "RequestEvidenceStage" WHERE handle=$1',[handle])).rowCount,1);
  await stageProbe.query('ROLLBACK');
  assert.equal((await stageProbe.query('SELECT payload FROM "RequestEvidenceStage" WHERE handle=$1',[handle])).rowCount,0);
 } finally { await stageProbe.query('ROLLBACK'); stageProbe.release(); }
 console.log('PASS: shared stage rejects unsigned and wrong-owner scope; transaction-local scope works');

	const filed = await json(student,'/requests',201,'POST',{
		type:'external_recognition',draftKey:'submitted-fixture',contextToken:options.data.contextToken,
		categoryCode:category,subject:'External workshop',description:'One external participation entitlement',uploadHandles:[handle],
	},{ 'Idempotency-Key':'file-fixture' });
	const id = filed.data.original.requestId;
	const detail = await json(student,'/requests/'+id,200);
	assert.equal(detail.data.request.status,'pending_review');
    // Real shared login: full workflow reads required; immutable Decision writes forbidden.
    await runtime.pool.query('SELECT prompt_id,request_id,closed_at FROM "RequestInformationPrompt" WHERE false');
    await runtime.pool.query('SELECT request_id,assignment_id,revision,outcome FROM "ManagedRequestDecision" WHERE false');
    await runtime.pool.query('SELECT note,reply FROM "RequestInformationPrompt" WHERE false');
    await runtime.pool.query('SELECT basis,reason,note FROM "ManagedRequestDecision" WHERE false');
    await assert.rejects(runtime.pool.query('UPDATE "ManagedRequestDecision" SET note=note WHERE false'),{code:'42501'});
    // Simulate an inconsistent state with no outstanding prompt. It must fail at COMMIT.
    const rawId=id.replace(/^m-/,'');
    assert.match(rawId,/^[0-9]+$/);
    const beforeConsistency=(await admin.query('SELECT status,version FROM "ManagedRequest" WHERE request_id=$1',[rawId])).rows[0];
    assert.equal(beforeConsistency.status,'pending_review');
    const invalidTx=await runtime.pool.connect();
    try {
        assert.equal((await invalidTx.query('SELECT session_user AS role')).rows[0].role,'app_runtime');
        await invalidTx.query('BEGIN');
        assert.equal((await invalidTx.query(`UPDATE "ManagedRequest" SET status='additional_information_required',version=version+1 WHERE request_id=$1`,[rawId])).rowCount,1);
        await assert.rejects(invalidTx.query('COMMIT'),{code:'23514',message:/Inconsistent request status, assignment, prompt, decision or evidence/});
    } finally { await invalidTx.query('ROLLBACK'); invalidTx.release(); }
    assert.deepEqual((await admin.query('SELECT status,version FROM "ManagedRequest" WHERE request_id=$1',[rawId])).rows[0],beforeConsistency);
    console.log('PASS: consistency constraint rejects invalid shared transaction; state unchanged');

	const evidenceId = (await admin.query(`SELECT evidence_id::text AS id FROM "ManagedRequestEvidence"`)).rows[0].id;
	const file = '/requests/'+id+'/evidence/'+evidenceId+'?revision=1&disposition=metadata';
	await json(student,file,200);
	await json(manager,file,200);
	const bytes = await fetch(base+file.replace('&disposition=metadata',''),{ headers:as(manager) });
	assert.equal(bytes.status,200);
	assert.match(await bytes.text(),/^%PDF/);
 const download=file.replace('&disposition=metadata','');
 const ownerBytes=await fetch(base+download,{headers:as(student)});
 assert.equal(ownerBytes.status,200);
 assert.match(await ownerBytes.text(),/^%PDF/);
 await json(other,download,404);
 await json(administrator,download,403);
 const payloadProbe=await runtime.pool.connect();
 const query='SELECT public.phase_c_request_payload($1,$2,$3,$4) IS NOT NULL AS allowed';
 const rawRequest=id.replace(/^m-/,'');
 try {
  await payloadProbe.query('BEGIN');
  assert.equal((await payloadProbe.query(query,[student,rawRequest,1,evidenceId])).rows[0].allowed,false);
  assert.equal(await bindSharedEvidenceScope(payloadProbe,{operation:'evidence_read',actor:student,request:rawRequest,revision:1,evidence:evidenceId}),true);
  assert.equal((await payloadProbe.query(query,[student,rawRequest,1,evidenceId])).rows[0].allowed,true);
  assert.equal((await payloadProbe.query(query,[manager,rawRequest,1,evidenceId])).rows[0].allowed,false);
  const {rows:[signed]}=await payloadProbe.query("SELECT current_setting('myhcmus.scoring_scope') AS message,current_setting('myhcmus.scoring_scope_mac') AS mac");
  await payloadProbe.query('ROLLBACK');
  await payloadProbe.query('BEGIN');
  await payloadProbe.query('SELECT pg_current_xact_id()');
  await payloadProbe.query("SELECT set_config('myhcmus.scoring_scope',$1,true),set_config('myhcmus.scoring_scope_mac',$2,true)",[signed.message,signed.mac]);
  assert.equal((await payloadProbe.query(query,[student,rawRequest,1,evidenceId])).rows[0].allowed,false);
 } finally { await payloadProbe.query('ROLLBACK'); payloadProbe.release(); }
 console.log('PASS: shared payload rejects unsigned, mismatched actor and replayed transaction scope');

	await json(other,file,404);
	await json(administrator,file,403);

	const unused = await staged('unused-fixture');
	assert.equal((await admin.query(`
		SELECT has_function_privilege('ai_gateway','public.phase_c_clean_expired_evidence(integer)','EXECUTE') AS allowed
	`)).rows[0].allowed,false);
	await admin.query(`UPDATE "RequestEvidenceStage" SET created_at=now()-interval '25 hours',expires_at=now()-interval '1 hour'
		WHERE handle=$1`,[unused]);
	const locked = await admin.connect();
	try {
		await locked.query('BEGIN');
		await locked.query('SELECT 1 FROM "RequestEvidenceStage" WHERE handle=$1 FOR UPDATE',[unused]);
		assert.equal((await runtime.pool.query('SELECT public.phase_c_clean_expired_evidence(100) AS n')).rows[0].n,0);
	} finally { await locked.query('ROLLBACK'); locked.release(); }
	assert.equal((await runtime.pool.query('SELECT public.phase_c_clean_expired_evidence(100) AS n')).rows[0].n,1);
	assert.equal((await admin.query('SELECT count(*) FROM "ManagedRequestEvidencePayload"')).rows[0].count,'1');
	await assert.rejects(runtime.pool.query('SELECT payload FROM "ManagedRequestEvidencePayload"'),{ code:'42501' });
	await json(administrator,assignment,200,'PUT',{ action:'revoke',expectedRevision:1,reason:'Assignment ended' });
	await json(manager,file,404);
	await admin.query('UPDATE "ManagedRequest" SET next_routing_at=now()');
	await requestRuntime!.assignment.retryDue(10);
	assert.equal((await json(student,'/requests/'+id,200)).data.request.status,'pending_assignment');
	await json(administrator,assignment,200,'PUT',{ action:'grant',expectedRevision:2,reason:'Reassigned to faculty' });
	await admin.query('UPDATE "ManagedRequest" SET next_routing_at=now()');
	await requestRuntime!.assignment.retryDue(10);
	await json(manager,file,200);
	const opening = await json(manager,'/manager/appeals/'+id+'/review-context?view=open',200);
	const opened = await json(manager,'/manager/appeals/'+id+'/open',200,'POST',{ open:true },
		{ 'Idempotency-Key':'test-open','If-Match':opening.etag });
	const prompted = await json(manager,'/manager/appeals/'+id+'/actions',200,'POST',{ action:'request_information',note:'Clarify attendance' },
		{ 'Idempotency-Key':'test-prompt','If-Match':opened.etag });
	const promptId = (await admin.query('SELECT prompt_id::text AS id FROM "RequestInformationPrompt"')).rows[0].id;
	const replied = await json(student,'/requests/'+id+'/replies',200,'POST',
		{ promptId,reply:'Attended in person',evidence:{ keepEvidenceIds:[evidenceId],uploadHandles:[] } },
		{ 'Idempotency-Key':'test-reply','If-Match':prompted.etag });
	assert.equal(replied.data.current.status,'pending_review');
	await json(student,file,200);
	await json(manager,file,404);
	await json(manager,file.replace('revision=1','revision=2'),200);
	const reopen = await json(manager,'/manager/appeals/'+id+'/review-context?view=open',200);
	const reopened = await json(manager,'/manager/appeals/'+id+'/open',200,'POST',{ open:true },
		{ 'Idempotency-Key':'test-reopen','If-Match':reopen.etag });
	await json(manager,'/manager/appeals/'+id+'/actions',200,'POST',
		{ action:'reject',disposition:'ordinary_rejection',reason:'The reviewed evidence is insufficient' },
		{ 'Idempotency-Key':'test-reject','If-Match':reopened.etag });
	await json(student,file,200);
	await json(manager,file.replace('revision=1','revision=2'),404);
	const activities = await json(student,'/requests/filing-options?type=activity_score_appeal&semesterId=20261',200);
	assert.equal(activities.data.activities.find((entry: { activity:{ id:string } }) => entry.activity.id === activity)?.awardState,'not_applicable');
	const subject = 'assessment:gpa-improvement';
	const appeal = await json(student,'/requests/filing-options?type=non_activity_score_appeal&semesterId=20261&policySubjectRef='+encodeURIComponent(subject),200);
	assert.equal(appeal.data.availability,'ready');
	await json(student,'/requests',201,'POST',{
		type:'non_activity_score_appeal',semesterId:'20261',policySubjectRef:subject,claim:'missing',
		draftKey:'missing-assessment',contextToken:appeal.data.contextToken,description:'The assessment is missing',
		uploadHandles:[await staged('missing-assessment')],
	},{ 'Idempotency-Key':'file-assessment' });
});
