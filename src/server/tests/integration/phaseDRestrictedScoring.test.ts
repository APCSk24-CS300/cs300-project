import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import type { RecognitionApprovalAuthority } from '../../src/services/RecognitionApproval.ts';
import { FakeRequestLogStore, FakeSettingsSource } from '../helpers/fakes.ts';
import { assertMatchesContract } from '../helpers/openapiContract.ts';

const connection = process.env.PHASE_D_TEST_DATABASE_URL;
const poolerPort = process.env.PHASE_D_TEST_POOLER_PORT;

test('normal restricted scoring confirms Activity credit, reconciles awards, and records approved Request effects', {
	skip:!connection,
}, async t => {
	const url = new URL(connection!);
	assert.equal(url.hostname,'127.0.0.1');
	assert.ok(['15434','15435'].includes(url.port),'Use a disposable local fixture port');
	assert.match(url.pathname,/^\/phase_d_test(?:_[a-z0-9]+)?$/);
	const database = url.pathname.slice(1);
	const runtimeUser = process.env.PHASE_D_TEST_POOLER_USER ?? 'app_runtime';
	if (poolerPort !== undefined) {
		assert.match(poolerPort,/^\d{1,5}$/);
		assert.ok(Number(poolerPort) > 0 && Number(poolerPort) <= 65535 && poolerPort !== url.port);
		assert.match(runtimeUser,/^app_runtime\.[a-z0-9]+$/);
	} else {
		assert.equal(runtimeUser,'app_runtime');
	}
	assert.ok(process.env.PHASE_D_TEST_RUNTIME_PASSWORD,'Expected disposable runtime password');
	const owner = new Pool({ connectionString:connection });
	t.after(() => owner.end());
	const migration = await owner.query("SELECT FROM schema_migrations WHERE name='031_phase_d_shared_scoring'");
	assert.equal(migration.rowCount,1);
	const manager = 'SEED-MANAGER', student = 'SEED-STUDENT-3', other = 'SEED-STUDENT-2', faculty = 'SEED-FAC-MCS';
	const zeroStudent = 'PHASE-D2-ZERO';
	const activity = 'MOCK-a_orientation_2026';
	const policyKey = 'hcmus-1028-2020-handbook-v1', interpretationRevision = 'training-policy-config-v1';
	const secret = 'isolated-phase-d-test-signing-key';
	const password = 'isolated-phase-d-test-requests';
	const today = "(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
	await owner.query(`
		INSERT INTO "User" (user_id,email,password_hash,full_name)
			SELECT '${zeroStudent}','phase-d2-zero@example.invalid',password_hash,'Phase D2 zero fixture'
			FROM "User" WHERE user_id='${student}';
		INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id)
			SELECT '${zeroStudent}',role_id,granted_by_user_id FROM "UserRole" WHERE user_id='${student}';
		INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
			SELECT '${zeroStudent}',permission_id,granted_by_user_id FROM "UserPermission" WHERE user_id='${student}'
			ON CONFLICT DO NOTHING;
		INSERT INTO "Student" (user_id,major_id,faculty_id,enrollment_year)
			SELECT '${zeroStudent}',major_id,faculty_id,enrollment_year FROM "Student" WHERE user_id='${student}';
		UPDATE "Semester" SET starts_at=${today}-2,ends_at=${today}+5 WHERE semester_id=20261;
		UPDATE "ScoringPolicyVersion" SET activation_at=now()-interval '30 days',activated_at=now()-interval '30 days' WHERE policy_version_id=1;
		UPDATE "OrganizationMember" SET starts_at=now()-interval '1 day' WHERE user_id='${manager}';
		INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
		SELECT '${manager}',permission_id,'SEED-ADMIN' FROM "Permission"
		WHERE code IN ('activity.manage','activity.reports.view','attendance.record','score.submit','appeal.review','appeal.window.manage') ON CONFLICT DO NOTHING;
		INSERT INTO "ManagerFaculty" (manager_user_id,faculty_id,assigned_by_user_id,source_ref)
			VALUES ('${manager}','${faculty}','SEED-ADMIN','Phase D test');
		INSERT INTO "StudentSemesterFaculty" (student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
			VALUES ('${student}',20261,'${faculty}','Phase D test','SEED-ADMIN'),
				('${zeroStudent}',20261,'${faculty}','Phase D test','SEED-ADMIN');
		INSERT INTO "SemesterTrainingPolicy" VALUES (20261,'${policyKey}','${interpretationRevision}','SEED-ADMIN',
			'Phase D fixture approval','Phase D fixture publication',now()-interval '5 days',now()-interval '4 days');
		INSERT INTO "TrainingAssessmentContext" (student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id)
			VALUES ('${student}',20261,'none',false,false,false,'Phase D test','${manager}');
		UPDATE "Activity" SET status='completed',title='Synthetic academic seminar' WHERE activity_id='${activity}';
		INSERT INTO "ActivityManage" (activity_id,user_id) VALUES ('${activity}','${manager}') ON CONFLICT DO NOTHING;
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
			VALUES ('${manager}','Activity','${activity}','activity.transition','Phase D test','{"status":"ongoing"}',
				jsonb_build_object('status','completed','completedAt',now()-interval '1 hour'));
	`);
	const { rows:[session] } = await owner.query<{ id:string }>(`
		UPDATE "ActivitySchedule" SET starts_at=now()-interval '3 hours',ends_at=now()-interval '2 hours',is_mandatory=true
		WHERE activity_id=$1 RETURNING schedule_id::text AS id`,[activity]);
	const { rows:[registration] } = await owner.query<{ id:string }>(`
		INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,registered_at,confirmed_at)
		VALUES ($1,$2,1,'confirmed',now()-interval '5 hours',now()-interval '5 hours')
		RETURNING registration_id::text AS id`,[activity,student]);
	await owner.query('INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id) VALUES ($1,$2,$3)',
		[activity,registration.id,session.id]);
	const { rows:[office] } = await owner.query<{ id:string }>(`SELECT organization_id::text AS id FROM "Organization"
		WHERE type='student_affairs_office' AND is_active`);
	Object.assign(process.env,{
		DB_HOST:url.hostname,DB_PORT:poolerPort ?? url.port,DB_NAME:database,DB_USER:runtimeUser,DB_PASSWORD:process.env.PHASE_D_TEST_RUNTIME_PASSWORD,
		AI_DB_HOST:url.hostname,AI_DB_PORT:url.port,AI_DB_NAME:database,JWT_SECRET:secret,STUDENT_AFFAIRS_OFFICE_ID:office.id,
	});
	// Reuse the singleton provisioned by the disposable full-schema runner.
	await owner.query('INSERT INTO phase_d_scope.signing_key(secret) VALUES ($1) ON CONFLICT (singleton) DO NOTHING',[randomBytes(32)]);
	const { rows:[scope] } = await owner.query<{ secret:Buffer }>('SELECT secret FROM phase_d_scope.signing_key WHERE singleton');
	assert.ok(Buffer.isBuffer(scope?.secret) && scope.secret.length === 32,'Expected disposable scoring signing key');
	process.env.D3_SCORING_SCOPE_KEY = scope.secret.toString('hex');
	const { createApp } = await import('../../src/app.ts');
	const { default:runtime } = await import('../../src/connections/db.ts');
	const { verifyRestrictedRuntime } = await import('../../src/connections/phaseC.ts');
	const verifiedRestrictedRuntime = await verifyRestrictedRuntime();
	assert.equal(verifiedRestrictedRuntime,true);
	if (process.env.PHASE_D_R6D_P2_TEST === 'yes') await t.test('P2 verified runtime sweeps multiple pages and resolves and delivers the creator notice', async () => {
		const { startRuntimeParticipationNotices } = await import('../../src/jobs/notificationReminders.ts');
		const { NotificationRepository } = await import('../../src/repositories/NotificationRepository.ts');
		const { NotificationService } = await import('../../src/services/NotificationService.ts');
		const ids = ['00-P2-VERIFY-01','00-P2-VERIFY-02'];
		await owner.query(`INSERT INTO "Activity"(activity_id,organization_id,title,category_id,semester_id,scoring_semester_id,
			capacity,registration_opens_at,registration_closes_at,status,created_by_user_id)
			SELECT id,a.organization_id,id,a.category_id,a.semester_id,a.scoring_semester_id,
				10,now()-interval '8 days',now()-interval '7 days','completed',$3
			FROM "Activity" a CROSS JOIN unnest($1::text[]) id WHERE a.activity_id=$2`,[ids,activity,manager]);
		await owner.query(`INSERT INTO "ActivityManage"(activity_id,user_id) SELECT id,$2 FROM unnest($1::text[]) id`,[ids,manager]);
		await owner.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
			SELECT $2,'Activity',id,'activity.transition','P2 isolated scheduler fixture','{"status":"ongoing"}',
				jsonb_build_object('status','completed','completedAt',clock_timestamp()-interval '100 hours')
			FROM unnest($1::text[]) id`,[ids,manager]);
		assert.equal(await startRuntimeParticipationNotices(runtime.pool,false,25,1),undefined);
		const stop = await startRuntimeParticipationNotices(runtime.pool,verifiedRestrictedRuntime,25,1);
		assert.ok(stop,'Expected the restricted v22 verification-notice capability');
		const queued = async () => (await owner.query<{ id:string; recipient:string; status:string }>(`SELECT
			v.notification_id::text AS id,v.recipient_user_id AS recipient,d.status FROM "VerificationNotice" v
			JOIN "NotificationDelivery" d USING (notification_id)
			WHERE v.activity_id=ANY($1) AND v.kind='reminder' ORDER BY v.activity_id`,[ids])).rows;
		try {
			for (let count=0; count<100 && (await queued()).length<2; count++) await delay(25);
		} finally {
			await stop();
		}
		const records = await queued();
		assert.deepEqual(records.map(({ recipient,status }) => [recipient,status]),[[manager,'pending'],[manager,'pending']]);
		const keys: (string | undefined)[] = [];
		const service = new NotificationService(new NotificationRepository(runtime.pool), {
			async send(request) {
				assert.equal(request.recipientUserId,manager);
				keys.push(request.idempotencyKey);
				return keys.length===1 ? { sent:false,error:'controlled transient failure' } : { sent:true };
			},
		});
		const { id } = records[0];
		assert.deepEqual(await service.resolveNotificationTarget(manager,'manager',id),
			{ available:true,href:`/manager/attendance-result/activities/${ids[0]}` });
		await service.retryEmail(manager,id);
		await service.retryEmail(manager,id);
		assert.deepEqual(keys,[`notification-email:${id}`,`notification-email:${id}`]);
		assert.equal((await queued())[0].status,'sent');
	});
	const { ActivityDiscoveryRepository } = await import('../../src/repositories/ActivityDiscoveryRepository.ts');
	const { FacultyAuthority } = await import('../../src/services/FacultyAuthority.ts');
	const { normalRequests } = await import('../../src/services/NormalRequests.ts');
	const { hasCompleteScoringInventory } = await import('../../src/repositories/ScoringInventory.ts');
 const requestsPool = runtime.pool;
 assert.equal((await owner.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='phase_c_requests'")).rows[0].rolcanlogin,false);
	const verified = new Map<string,NonNullable<Awaited<ReturnType<RecognitionApprovalAuthority>>>>();
	const requests = normalRequests(requestsPool,runtime.pool,new FacultyAuthority(office.id),secret,async (_db,{ head }) =>
		verified.get(head.id) ?? null);
	const aiScoreResults: unknown[] = [];
	const server = createApp({ quiet:true,verifiedRestrictedRuntime,requests,settingsSource:new FakeSettingsSource(),requestLogStore:new FakeRequestLogStore(),
		llmClient:{ async generate(_turns,_system,tools) {
			const result = tools?.exchanges[0]?.results[0];
			if (!result) return { text:'',blocked:false,toolCalls:[{ name:'get_my_training_score',args:{} }] };
			aiScoreResults.push(result.rows);
			return { text:'Training score lookup complete.',blocked:false };
		} },
	}).listen(0,'127.0.0.1');
	await once(server,'listening');
	t.after(async () => {
		await new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
		await runtime.pool.end();
	});
	await t.test('restricted evidence cleanup preserves custody, scope and writer synchronization', async () => {
		const { bindTrainingScoreLifecycleScope } = await import('../../src/repositories/PrivateScoringScope.ts');
		const handles = Array.from({ length:4 }, () => randomUUID());
		const cleanup = 'SELECT public.phase_c_clean_expired_evidence(100) AS n';
		assert.deepEqual((await runtime.pool.query('SELECT current_user, session_user')).rows,
			[{ current_user:'app_runtime',session_user:'app_runtime' }]);
		assert.equal((await runtime.pool.query(cleanup)).rows[0].n,0);
		await owner.query(`INSERT INTO "RequestEvidenceStage"
			(handle,owner_id,operation,draft_key,file_name,mime_type,size_bytes,digest,created_at,expires_at,consumed_at,payload)
			SELECT handle,$2,'create',handle::text,'cleanup.pdf','application/pdf',octet_length(payload),
				encode(sha256(payload),'hex'),now()-age,now()+expiry,
				CASE WHEN n=3 THEN now()-interval '2 days' END,CASE WHEN n<>3 THEN payload END
			FROM unnest($1::uuid[]) WITH ORDINALITY AS h(handle,n)
			JOIN (VALUES (1,interval '3 days',interval '-1 day'), (2,interval '3 days',interval '1 day'),
				(3,interval '3 days',interval '-1 day'), (4,interval '2 hours',interval '-1 hour')) AS d(i,age,expiry) ON n=i
			CROSS JOIN (SELECT convert_to('%PDF-1.4 cleanup fixture','UTF8') AS payload) bytes`,[handles,student]);
		const staged = 'SELECT to_jsonb(s) AS evidence FROM "RequestEvidenceStage" s WHERE handle=ANY($1::uuid[]) ORDER BY array_position($1::uuid[],handle)';
		const before = (await owner.query(staged,[handles])).rows;
		assert.equal(before.length,4);
		assert.ok(before[0].evidence.payload && before[1].evidence.payload &&
			before[2].evidence.consumed_at && before[3].evidence.payload);
		assert.equal((await runtime.pool.query('SELECT payload FROM "RequestEvidenceStage" WHERE handle=ANY($1::uuid[])',[handles])).rowCount,0);
		assert.equal((await runtime.pool.query('UPDATE "RequestEvidenceStage" SET payload=NULL WHERE handle=ANY($1::uuid[])',[handles])).rowCount,0);
		await assert.rejects(runtime.pool.query('SELECT payload FROM "ManagedRequestEvidencePayload"'),{ code:'42501' });
		await assert.rejects(runtime.pool.query('SELECT secret FROM phase_d_scope.signing_key'),{ code:'42501' });

		const writer = await runtime.pool.connect();
		const finalizer = await owner.connect();
		try {
			await writer.query('BEGIN');
			assert.ok(await bindTrainingScoreLifecycleScope(writer,{ operation:'lifecycle_scan' }));
			await assert.rejects(writer.query(cleanup),{ code:'42501',message:'Lifecycle scope cannot modify scoring sources' });
			await writer.query('ROLLBACK');
			assert.deepEqual((await owner.query(staged,[handles])).rows,before);

			await finalizer.query('BEGIN');
			await finalizer.query('SELECT pg_advisory_xact_lock(20261222,20)');
			await writer.query('BEGIN');
			await writer.query("SET LOCAL lock_timeout = '250ms'");
			await assert.rejects(writer.query(cleanup),{ code:'55P03' });
			await writer.query('ROLLBACK');
			await finalizer.query('ROLLBACK');

			await writer.query('BEGIN');
			assert.equal((await writer.query(cleanup)).rows[0].n,1);
			assert.equal((await finalizer.query('SELECT pg_try_advisory_xact_lock(20261222,20) AS locked')).rows[0].locked,false);
			await writer.query('COMMIT');
		} finally {
			await writer.query('ROLLBACK').finally(() => writer.release());
			await finalizer.query('ROLLBACK').finally(() => finalizer.release());
		}
		assert.deepEqual((await owner.query(staged,[handles])).rows,[
			{ evidence:{ ...before[0].evidence,payload:null } },...before.slice(1),
		]);
		assert.equal((await runtime.pool.query(cleanup)).rows[0].n,0);
	});
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('Missing HTTP address');
	const base = `http://127.0.0.1:${address.port}/api/v1`;
	const auth = (actor:string) => ({ Authorization:'Bearer '+jwt.sign({ sub:actor },secret) });
	async function call(actor:string,path:string,status:number,body?:unknown,headers:Record<string,string> = {},method = body === undefined ? 'GET' : 'POST') {
		const response = await fetch(base+path,{ method,headers:{ ...auth(actor),...headers,
			...(body !== undefined && { 'Content-Type':'application/json' }) },body:body === undefined ? undefined : JSON.stringify(body) });
		const result = await response.json();
		assert.equal(response.status,status,`${method} ${path} ${JSON.stringify(result)}`);
		return { data:result.data,etag:response.headers.get('etag') ?? '' };
	}
	const writing = (etag:string,key = randomUUID()) => ({ 'If-Match':etag,'Idempotency-Key':key });
	const publication = { semesterId:'20261',policyKey,interpretationRevision,mode:'required_numeric_base',
		ruleKey:'1.9.seminar',criterionId:'1',policyVersionId:'1',publicationRef:'phase-d-fixture',reason:'Verified organizer selection' };
	const policyPath = '/manager/activities/'+activity+'/training-policy';
	await call(student,policyPath,403,publication);
	await call(manager,policyPath,409,publication);
	// Seed historical receipts as the disposable owner. Shared runtime can consume them.
	const bindLegacyFixture = async (activityId:string, publicationRef:string, numeric:boolean) => {
		await owner.query(`WITH existing_or_seeded_score AS (
			INSERT INTO "ActivityScore"(activity_id,policy_version_id,base_points)
			SELECT $1,1,5 WHERE $7 ON CONFLICT DO NOTHING
		)
		INSERT INTO "ActivityTrainingPolicy"(activity_id,semester_id,policy_key,interpretation_revision,mode,
			base_rule_key,criterion_id,policy_version_id,approved_by_user_id,approval_ref,publication_ref,approved_at,published_at)
		VALUES ($1,20261,$2,$3,CASE WHEN $7 THEN 'required_numeric_base' ELSE 'participation_only' END,
			CASE WHEN $7 THEN $4 END,CASE WHEN $7 THEN 1 END,CASE WHEN $7 THEN 1 END,
			$5,'phase-d-fixture-owner',$6,now(),now())`,
		[activityId,policyKey,interpretationRevision,publication.ruleKey,manager,publicationRef,numeric]);
	};
	await bindLegacyFixture(activity,publication.publicationRef,true);
	const discovery = new ActivityDiscoveryRepository(runtime.pool);
	const [discovered] = await discovery.list(student,{ scoreCriterionId:[publication.criterionId] },activity);
	assert.ok(discovered?.score);
	assert.equal(discovered.score.criterionId,publication.criterionId);
	assert.equal(discovered.score.basePoints,5);
	const attendancePath = '/manager/attendance-result/activities/'+activity;
	const draft = await call(manager,attendancePath+'/sessions/'+session.id+'/previews',201,
		{ operation:'create',registrationIds:[registration.id] });
	await call(manager,'/manager/attendance-result/previews/'+draft.data.previewId+'/confirm',200,{ confirmed:true },writing(draft.etag));
	const proposal = await call(manager,attendancePath+'/proposal',200);
	assert.equal(proposal.data.canConfirm,true,JSON.stringify(proposal.data.blockers));
	const credits = await Promise.all(Array.from({ length:2 },() =>
		call(manager,attendancePath+'/versions',200,{ confirmed:true },writing(proposal.etag))));
	assert.deepEqual(credits[0],credits[1]);
	const awards = '/manager/training-score-evidence/previews';
	async function score() {
		const { data } = await call(student,'/training-scores/me/policy-summary?semesterId=20261',200);
		assert.notEqual(data.total,null,JSON.stringify(data));
		return data.total;
	}
	assert.equal(await score(),5);
	assert.deepEqual((await owner.query(`SELECT c.origin,t.points_awarded::text AS points,m.rule_key AS rule
		FROM "ActivityScoreAwardClaim" c JOIN "TrainingScore" t USING (score_id) JOIN "TrainingScoreRuleLink" m USING (score_id)
		WHERE c.activity_id=$1`,[activity])).rows,[{ origin:'participation',points:'5.00',rule:publication.ruleKey }]);
	const award = { studentNumber:student,groupKey:'1.7',action:'record',
		reason:'Verified faculty-level academic competition organizing committee role',value:{ kind:'rule',ruleKey:'1.7.organizer' } };
	// The Handbook must reject overlapping entitlements on the already-scored activity.
	const overlap = await call(manager,awards,201,{ scope:{ kind:'additional_award',activityId:activity },rows:[award] });
	assert.equal(overlap.data.items[0].disposition,'conflict',JSON.stringify(overlap.data.items));
	assert.equal(overlap.data.items[0].issues[0].code,'CONFLICTING_EVIDENCE');
	assert.equal(await score(),5);

	// A separate, participation-only competition supports the full additional-award lifecycle.
	const awardActivity = 'PHASE-D-AWARD-COMPETITION';
	assert.equal((await owner.query(`INSERT INTO "Activity"
		(activity_id,organization_id,title,description,category_id,semester_id,scoring_semester_id,capacity,
		 registration_opens_at,registration_closes_at,status,created_by_user_id,min_attended_sessions,topic,waitlist_enabled,attendance_rule)
		SELECT $1,organization_id,'Synthetic faculty academic competition','Disposable Phase D fixture',category_id,
		 semester_id,scoring_semester_id,10,now()-interval '2 days',now()-interval '4 hours','completed',$2,1,'neither',false,'Attend required sessions.'
		FROM "Activity" WHERE activity_id=$3`,[awardActivity,manager,activity])).rowCount,1);
	await owner.query('INSERT INTO "ActivityManage"(activity_id,user_id) VALUES($1,$2)',[awardActivity,manager]);
	await owner.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
		VALUES ($2,'Activity',$1,'activity.transition','Independent award fixture','{"status":"ongoing"}',
			jsonb_build_object('status','completed','completedAt',now()-interval '1 hour'))`,[awardActivity,manager]);
	const { rows:[awardSession] } = await owner.query<{ id:string }>(`INSERT INTO "ActivitySchedule"
		(activity_id,starts_at,ends_at,location,access_mode,is_mandatory)
		VALUES ($1,now()-interval '3 hours',now()-interval '2 hours','Phase D fixture room','offline',true)
		RETURNING schedule_id::text AS id`,[awardActivity]);
	const { rows:[awardRegistration] } = await owner.query<{ id:string }>(`INSERT INTO "Registration"
		(activity_id,user_id,attempt_number,status,registered_at,confirmed_at)
		VALUES ($1,$2,1,'confirmed',now()-interval '5 hours',now()-interval '5 hours')
		RETURNING registration_id::text AS id`,[awardActivity,student]);
	await owner.query('INSERT INTO "RegistrationSession"(activity_id,registration_id,schedule_id) VALUES($1,$2,$3)',
		[awardActivity,awardRegistration.id,awardSession.id]);
	await bindLegacyFixture(awardActivity,'phase-d-independent-award',false);
	const awardPath = '/manager/attendance-result/activities/'+awardActivity;
	const awardDraft = await call(manager,awardPath+'/sessions/'+awardSession.id+'/previews',201,
		{ operation:'create',registrationIds:[awardRegistration.id] });
	await call(manager,'/manager/attendance-result/previews/'+awardDraft.data.previewId+'/confirm',200,
		{ confirmed:true },writing(awardDraft.etag));
	const awardProposal = await call(manager,awardPath+'/proposal',200);
	assert.equal(awardProposal.data.canConfirm,true,JSON.stringify(awardProposal.data.blockers));
	await call(manager,awardPath+'/versions',200,{ confirmed:true },writing(awardProposal.etag));
	assert.equal(await score(),5);
	assert.equal((await owner.query('SELECT FROM "ActivityScoreAwardClaim" WHERE activity_id=$1',[awardActivity])).rowCount,0);
	async function saveAward(row:object) {
		const preview = await call(manager,awards,201,{ scope:{ kind:'additional_award',activityId:awardActivity },rows:[row] });
		assert.equal(preview.data.items[0].disposition,'ready',JSON.stringify(preview.data.items));
		return (await call(manager,awards+'/'+preview.data.previewId+'/confirm',200,
			{ confirmedRowIds:['1'],acknowledgeCorrectionsAndRevocations:true },writing(preview.etag))).data.items[0].record;
	}
	const added = await saveAward(award);
	assert.equal(await score(),15);
	const corrected = await saveAward({ ...award,action:'correct',recordId:added.recordId,expectedRevision:added.revision,
		reason:'Corrected organizer role to certified collaborator',value:{ kind:'rule',ruleKey:'1.7.collaborator' } });
	assert.equal(corrected.revision,2);
	assert.equal(await score(),10);
	const revoked = await saveAward({ ...award,value:undefined,action:'revoke',recordId:added.recordId,expectedRevision:corrected.revision });
	assert.equal(revoked.state,'revoked');
	assert.equal(revoked.revision,3);
	assert.equal(await score(),5);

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
	const subject = 'assessment:gpa', assessment = { policySubjectRef:subject,semesterId:'20261' };
	const request = await file('non_activity_score_appeal','&semesterId=20261&policySubjectRef='+subject,{ ...assessment,claim:'missing' });
	const context = await call(manager,request.path+'/review-context',200);
	assert.ok(context.data.decisionToken,JSON.stringify(context.data));
	const approval = { action:'approve',type:'non_activity_score_appeal',decisionToken:context.data.decisionToken,
		evidenceIds:[request.evidenceId],verificationBasis:'Evidence establishes the historical assessment',
		recordChange:{ operation:'record_missing',value:{ kind:'rule',rule:{ policyKey,ruleKey:'1.2.gpa-6.5' },requestedPoints:7 } } };
	const sameDecision = writing(context.etag);
	await owner.query(`CREATE FUNCTION phase_d_fixture_fail_replay() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'Phase D fixture could not save the approval receipt'; END $$;
		CREATE TRIGGER phase_d_fixture_fail_replay BEFORE INSERT ON "RequestReplayReceipt"
			FOR EACH ROW WHEN (NEW.operation='approve') EXECUTE FUNCTION phase_d_fixture_fail_replay()`);
	try {
		await call(manager,request.path+'/actions',500,approval,sameDecision);
		assert.equal(await score(),5);
		assert.deepEqual((await owner.query('SELECT status FROM "ManagedRequest" WHERE request_id=$1',
			[request.requestId.slice(2)])).rows,[{ status:'under_review' }]);
		assert.equal((await owner.query('SELECT FROM "ManagedRequestDecision" WHERE request_id=$1',
			[request.requestId.slice(2)])).rowCount,0);
	} finally {
		await owner.query('DROP TRIGGER phase_d_fixture_fail_replay ON "RequestReplayReceipt"; DROP FUNCTION phase_d_fixture_fail_replay()');
	}
	const decision = await call(manager,request.path+'/actions',200,approval,sameDecision);
	assert.equal(decision.data.current.status,'approved');
	assert.equal((await call(manager,request.path+'/actions',200,approval,sameDecision)).data.replayed,true);
	assert.equal(await score(),12);

	const external = await file('external_recognition','',{ subject:'Equivalent seminar from the same occurrence' });
	const unavailable = await call(manager,external.path+'/review-context',200);
	assert.equal(unavailable.data.decisionToken,undefined);
	const occurredAt = new Date(Date.now()-2*3600000).toISOString();
	const choice = { ruleKey:publication.ruleKey,criterionId:'1',policyVersionId:'1' };
	const command = (entry:{ evidenceId:string },token:string) => ({
		action:'approve',type:'external_recognition',decisionToken:token,evidenceIds:[entry.evidenceId],
		verificationBasis:'Issuer evidence verified',ruleSelectionBasis:'Seminar participation',
		entitlementBasis:'One credit per verified occurrence',rule:{ policyKey,ruleKey:choice.ruleKey },
		occurrenceVerification:{ occurredAt,verificationBasis:'Issuer timestamp verified' },
	});
	verified.set(external.requestId.slice(2),{ occurrenceRef:activity,occurredAt,revision:'fixture-issuer-1',choices:[choice] });
	const equivalent = await call(manager,external.path+'/review-context',200);
	assert.ok(equivalent.data.decisionToken,JSON.stringify(equivalent.data));
	await call(manager,external.path+'/actions',409,command(external,equivalent.data.decisionToken),writing(equivalent.etag));
	const independent = await file('external_recognition','',{ subject:'Independent external seminar occurrence' });
	verified.set(independent.requestId.slice(2),{ occurrenceRef:'fixture-seminar-2',occurredAt,revision:'fixture-issuer-2',choices:[choice] });
	const ready = await call(manager,independent.path+'/review-context',200);
	const recognized = await call(manager,independent.path+'/actions',200,command(independent,ready.data.decisionToken),writing(ready.etag));
	assert.equal(recognized.data.current.status,'approved');
	assert.equal(await score(),17);
	await call(other,'/requests/'+independent.requestId,404);

	const historical = 'MOCK-academic_communication_2026';
	await assert.rejects(runtime.pool.query(`INSERT INTO "ActivityScore" (activity_id,policy_version_id,base_points)
		VALUES ($1,1,5)`,[historical]),{ code:'42501' });
	const { rows:[historicalSession] } = await owner.query<{ id:string }>(`
		UPDATE "ActivitySchedule" SET starts_at=now()-interval '3 hours',ends_at=now()-interval '2 hours',is_mandatory=true
		WHERE activity_id=$1 RETURNING schedule_id::text AS id`,[historical]);
	await owner.query(`UPDATE "Activity" SET status='completed',title='Synthetic historical academic seminar' WHERE activity_id=$1`,[historical]);
	await owner.query(`INSERT INTO "ActivityManage" (activity_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,[historical,manager]);
	await owner.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
		VALUES ($2,'Activity',$1,'activity.transition','Phase D historical fixture','{"status":"ongoing"}',
			jsonb_build_object('status','completed','completedAt',now()-interval '1 hour'))`,[historical,manager]);
	const { rows:[historicalRegistration] } = await owner.query<{ id:string }>(`
		INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,registered_at,confirmed_at)
		VALUES ($1,$2,1,'confirmed',now()-interval '5 hours',now()-interval '5 hours')
		RETURNING registration_id::text AS id`,[historical,student]);
	await owner.query('INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id) VALUES ($1,$2,$3)',
		[historical,historicalRegistration.id,historicalSession.id]);
	await bindLegacyFixture(historical,'historical-fixture',true);
	const historicalDraft = await call(manager,'/manager/attendance-result/activities/'+historical+'/sessions/'+historicalSession.id+'/previews',
		201,{ operation:'create',registrationIds:[historicalRegistration.id] });
	await call(manager,'/manager/attendance-result/previews/'+historicalDraft.data.previewId+'/confirm',200,
		{ confirmed:true },writing(historicalDraft.etag));
	const { withTransaction,writeAudit } = await import('../../src/repositories/AdminAudit.ts');
	const { readOfficialParticipationReview } = await import('../../src/services/ParticipationVerificationService.ts');
	const { attendanceSessionCards } = await import('../../src/repositories/AttendanceListRepository.ts');
	const { recordParticipationListVersion } = await import('../../src/repositories/ParticipationListVersionRepository.ts');
	await withTransaction(owner,async db => {
		// Reproduce a preexisting official result whose Participation never received its base award.
		const reviewed = await readOfficialParticipationReview(db,historical,'approved_binding',true);
		assert.equal(reviewed.participants.length,1);
		const sessions = (await attendanceSessionCards(db,historical)).map(card => ({
			sessionId:card.sessionId,startsAt:card.startsAt.toISOString(),endsAt:card.endsAt.toISOString(),
			location:card.location,registeredCount:card.registeredCount!,attendedCount:card.attendedCount!,
		}));
		const auditId = await writeAudit(db,{ actorUserId:manager,entityType:'ParticipationListVersion',entityId:historical,
			action:'participation.list.confirm',reason:'Historical official result fixture' },true);
		await recordParticipationListVersion(db,{ activityId:historical,actor:manager,version:1,
			confirmedAt:new Date().toISOString(),completedAt:reviewed.completedAt!,evidenceKey:reviewed.revision,
			reviewToken:reviewed.revision,auditId,scoringSemesterId:'20261',minimum:1,
			snapshot:{ schemaVersion:1,evidence:reviewed.evidence,participants:reviewed.participants,sessions } });
		await db.query('INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES ($1,$2)',[historicalRegistration.id,manager]);
	});
	// Neither real runtime login may invent points without an award claim and approved lineage.
	const {rows:[uncredited]}=await owner.query('SELECT participation_id::text AS id FROM "Participation" WHERE registration_id=$1',[historicalRegistration.id]);
	assert.ok(uncredited?.id);
	const scoreBefore=await score();
	for (const [login,pool] of [['app_runtime',runtime.pool]] as const) {
		const db=await pool.connect();
		try {
			assert.equal((await db.query('SELECT session_user AS role')).rows[0].role,login);
			await db.query('BEGIN');
			const created=await db.query('INSERT INTO "TrainingScore" (participation_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_by_user_id,awarded_at) VALUES ($1,1,1,20261,5,5,5,$2,clock_timestamp()) RETURNING score_id',[uncredited.id,manager]);
			assert.equal(created.rowCount,1);
			await assert.rejects(db.query('COMMIT'),{code:'42501',message:/Restricted scoring requires approved effect lineage/});
		} finally { await db.query('ROLLBACK'); db.release(); }
		assert.equal((await owner.query('SELECT FROM "TrainingScore" WHERE participation_id=$1',[uncredited.id])).rowCount,0);
		assert.equal(await score(),scoreBefore);
		console.log('PASS: '+login+' cannot commit numeric score without lineage; score unchanged');
	}
	const missing = await file('activity_score_appeal','&semesterId=20261&activityId='+historical,{ activityId:historical });
	const missingContext = await call(manager,missing.path+'/review-context',200);
	assert.equal(missingContext.data.relatedSourceState,'missing',JSON.stringify(missingContext.data));
	const effect = await call(manager,missing.path+'/actions',200,{
		action:'approve',type:'activity_score_appeal',decisionToken:missingContext.data.decisionToken,
		verificationBasis:'Official historical participation establishes the missing base award',evidenceIds:[missing.evidenceId],
	},writing(missingContext.etag));
	assert.equal(effect.data.current.status,'approved');
	assert.equal(await score(),22);
	const currentScore = '/training-scores/me/current-policy-summary';
	const adminReport = '/admin/reports/training-scores?semesterId=20261';
	const reportDate = (days:number) => new Date(Date.now()+7*3600000+days*86400000).toISOString().slice(0,10);
	const managerReport = '/manager/reports/training-scores?scope=activity&activityId='+activity+
		'&from='+reportDate(-1)+'&to='+reportDate(1);
	const assertScore = async (actor:string,status:string,total:number|null) => {
		const { data } = await call(actor,currentScore,200);
		assertMatchesContract('GET',currentScore,200,{ success:true,data });
		assert.deepEqual([data.status,data.total],[status,total]);
		const previousResults = aiScoreResults.length;
		await call(actor,'/ai/chat',200,{ message:'What is my training score?' });
		assert.equal(aiScoreResults.length,previousResults+1,'Expected a fresh AI tool result for this request');
		assert.deepEqual(aiScoreResults.at(-1),[{ semester_id:'20261',status,total }]);
	};
	await assertScore(student,'available',22);
	await call(manager,currentScore,403);
	await call(student,adminReport,403);
	await call(student,managerReport,403);
	assert.equal((await call(manager,managerReport,200)).data.verifiedAwards,1);
	const initialReport = (await call('SEED-ADMIN',adminReport,200)).data;
	assert.equal(initialReport.averageScore,22);

	async function confirmAssessment(row:object) {
		const preview = await call(manager,awards,201,{
			scope:{ kind:'non_activity',facultyId:faculty,semesterId:'20261' },rows:[{ studentNumber:zeroStudent,reason:'Verified GPA fixture',...row }],
		});
		assert.equal(preview.data.items[0].disposition,'ready',JSON.stringify(preview.data.items));
		return (await call(manager,awards+'/'+preview.data.previewId+'/confirm',200,{ confirmedRowIds:['1'],acknowledgeCorrectionsAndRevocations:true },writing(preview.etag))).data.items[0].record;
	}
	const unknownGpa = await confirmAssessment({ groupKey:'gpa',value:{ kind:'unknown' } });
	assert.equal(unknownGpa.state,'unknown');
	assert.equal(unknownGpa.rawPoints,null);
	await assertScore(zeroStudent,'incomplete',null);
	assert.equal((await call('SEED-ADMIN',adminReport,200)).data.coverage.incomplete,1);
	const confirmedZero = await confirmAssessment({ groupKey:'gpa',action:'correct',recordId:unknownGpa.recordId,
		expectedRevision:unknownGpa.revision,value:{ kind:'points',points:0 } });
	assert.equal(confirmedZero.revision,2);
	assert.equal(confirmedZero.state,'confirmed');
	assert.equal(confirmedZero.rawPoints,'0');
	await assertScore(zeroStudent,'available',0);
	const combinedReport = (await call('SEED-ADMIN',adminReport,200)).data;
	assert.equal(combinedReport.averageScore,11);
	assert.equal(combinedReport.coverage.confirmedZero,1);
	assert.equal(combinedReport.distribution[0].studentCount,2);

	// Owned score reads use the scoped Requests pool; also cover the legacy runtime reader.
	await owner.query(`CREATE POLICY phase_d2_test_hide_evidence ON "TrainingEvidenceState" AS RESTRICTIVE
		FOR SELECT TO app_runtime, phase_c_requests USING (student_user_id <> '${zeroStudent}')`);
	try {
		await assertScore(zeroStudent,'unavailable',null);
		const hiddenReport = (await call('SEED-ADMIN',adminReport,200)).data;
		assert.equal(hiddenReport.coverage.unavailable,initialReport.coverage.unavailable+1);
		assert.equal(hiddenReport.averageScore,22);
	} finally {
		await owner.query('DROP POLICY phase_d2_test_hide_evidence ON "TrainingEvidenceState"');
	}
	await owner.query(`INSERT INTO "Registration"(activity_id,user_id,attempt_number,status,registered_at,decided_at,decided_by_user_id)
		SELECT $1,$2,2,'cancelled',starts_at-interval '1 hour',starts_at,$3 FROM "ActivitySchedule" WHERE schedule_id=$4`,
		[activity,student,manager,session.id]);
	const cancellation = await call(manager,attendancePath+'/proposal',200);
	assert.equal(cancellation.data.canConfirm,false);
	assert.ok(cancellation.data.blockers.includes('REGISTRATION_EVIDENCE_UNAVAILABLE'));
	await call(manager,'/manager/training-score-evidence/options?kind=additional_award&activityId='+activity,409);

	await assert.rejects(runtime.pool.query('SELECT payload FROM "ManagedRequestEvidencePayload"'),{ code:'42501' });
	// The merged workflow needs Decision reads; do not mistake this for the old role boundary.
 await runtime.pool.query('SELECT FROM "ManagedRequestDecision"');
 await assert.rejects(runtime.pool.query('UPDATE "ManagedRequestDecision" SET note=note WHERE false'),{code:'42501'});
	await assert.rejects(requestsPool.query('SELECT payload FROM "ManagedRequestEvidencePayload"'),{ code:'42501' });
	const probe = await owner.connect();
	try {
		await probe.query('BEGIN');
		await probe.query(`CREATE POLICY phase_d_test_hide_recognition ON "RecognitionEntitlement" AS RESTRICTIVE
			FOR SELECT TO app_runtime USING (false)`);
		await probe.query('SET LOCAL ROLE app_runtime');
		assert.equal(await hasCompleteScoringInventory(probe,[student],['RecognitionEntitlement']),false);
		assert.equal(await hasCompleteScoringInventory(probe,[other],['RecognitionEntitlement']),true);
	} finally { await probe.query('ROLLBACK'); probe.release(); }
});
