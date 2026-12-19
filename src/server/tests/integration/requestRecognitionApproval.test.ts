import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import type { PoolClient } from 'pg';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { readHistoricalTrainingPolicy } from '../../src/repositories/TrainingPolicyRepository.ts';
import type { EvidenceReviewRow } from '../../src/repositories/TrainingEvidenceRepository.ts';
import { controlledTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import { TrainingEvidenceLifecycle, type RuleEvidenceWrite } from '../../src/services/TrainingEvidenceLifecycle.ts';
import { findEvidenceOccurrenceConflicts, lockTrainingPolicyOccurrences } from '../../src/services/TrainingEvidenceOccurrence.ts';
import { configuredPolicyRevision, distinctEntitlementRevision, handbookPolicyKey, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { conflictsOnPolicyOccurrence, policyOccurrenceEntitlementRef, policyOccurrenceKey } from '../../src/services/TrainingPolicyOccurrence.ts';
import { readApprovedActivityBaseConfiguration } from '../../src/repositories/ActivityTrainingPolicyRepository.ts';
import { findActivityBaseOccurrenceConflicts } from '../../src/services/TrainingEvidenceOccurrence.ts';
import { defaultReferences, requestRecognitionHttp } from '../helpers/requestRecognitionHttp.ts';
import { applyRecognitionEntitlementMigration, applyRequestsMigration, requestsDatabaseUrl, requestsFixture } from '../helpers/requestsPostgres.ts';

const student = 'f7-s1';
const manager = 'f7-manager';
const participationRule = '1.3.2.participation';
const prizeRule = '1.3.2.first';
const firstScope = { kind:'faculty',facultyId:'F7',semesterId:'1' } as const;
const secondScope = { ...firstScope,semesterId:'2' } as const;
const put = (body: object, etag?: string | null, key = randomUUID()): RequestInit => ({
	method:'POST',body:JSON.stringify(body),headers:{
		'Content-Type':'application/json','Idempotency-Key':key,...(etag && { 'If-Match':etag }),
	},
});

async function fixture(t: TestContext) {
	const { pool,close } = await requestsFixture();
	t.after(close);
	await applyRequestsMigration(pool);
	await applyRecognitionEntitlementMigration(pool);
	await pool.query(`
		INSERT INTO "Semester" VALUES (2,'Q22627','2027-01-01','2027-04-30');
		INSERT INTO "RoleAllowedPermission" (role_id,permission_code) VALUES (41,'score.submit') ON CONFLICT DO NOTHING;
		INSERT INTO "UserPermission" (user_id,permission_id) VALUES ('f7-manager',53) ON CONFLICT DO NOTHING;
		INSERT INTO "ScoreCriterion" (code,name) VALUES ('UC25-TEST','Controlled legacy criterion');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,activated_at,weight,min_points,max_points,semester_cap)
			VALUES (1,1,'2026-08-31T17:00Z','2026-08-01T00:00Z',1,0,20,20);
	`);
	await pool.query(`INSERT INTO "SemesterTrainingPolicy" VALUES
		(1,$1,$2,'f7-manager','fixture historical approval','fixture publication','2026-04-01','2026-05-01'),
		(2,$1,$2,'f7-manager','fixture later approval','fixture publication','2026-06-01','2026-07-01')`,
	[policyKey,distinctEntitlementRevision]);
	return pool;
}

async function insertRuleEvidence(db: PoolClient, input: RuleEvidenceWrite) {
	const { rows:[row] } = await db.query<{ id:string }>(`INSERT INTO "TrainingPolicyEvidence"
		(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,'verified',$8,now()) RETURNING evidence_id::text AS id`,
	[input.studentId,input.scope.semesterId,input.policyKey,input.ruleKey,input.occurrenceKey,input.submissionRef,input.points,input.actor]);
	return row.id;
}

async function writeLegacyRecognition(db: PoolClient, occurrenceRef: string) {
	const { rows:[score] } = await db.query<{ id:string }>(`WITH approved_appeal AS (
		INSERT INTO "Appeal" (submitted_by_user_id,type,description,status,reviewed_by_user_id,response,reviewed_at)
		VALUES ('f7-s1','recognition','Fixture external competition','approved','f7-manager','Verified fixture',now())
		RETURNING appeal_id
	), detail AS (
		INSERT INTO "RecognitionRequestDetail" (appeal_id,title,occurred_at,is_internal,category,target_semester_id,proposed_criterion_id)
		SELECT appeal_id,'Fixture external competition','2026-09-14T09:00:00+07:00',false,'academic',1,1 FROM approved_appeal
		RETURNING appeal_id,title,occurred_at
	), recognized AS (
		INSERT INTO "Recognition" (appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id)
		SELECT appeal_id,'f7-s1',title,occurred_at,1,1,1,'f7-manager' FROM detail RETURNING recognition_id
	)
	INSERT INTO "TrainingScore" (recognition_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
	SELECT recognition_id,1,1,1,5,5,5,'f7-manager' FROM recognized RETURNING score_id::text AS id`);
	await db.query(`INSERT INTO "RecognitionEntitlement" VALUES ($1,$2,$3,$4,$5,$6,$7)`,[score.id,student,occurrenceRef,
		policyOccurrenceEntitlementRef(student,occurrenceRef,'1.3.2.contestant'),policyKey,distinctEntitlementRevision,participationRule]);
}

async function waitOnOccurrence(db: PoolClient) {
	const { rows:[own] } = await db.query<{ pid:number }>('SELECT pg_backend_pid() AS pid');
	for (let attempt = 0; attempt < 150; attempt++) {
		const { rows:[status] } = await db.query<{ waiting:boolean }>(`SELECT EXISTS (
			SELECT FROM pg_locks WHERE locktype='advisory' AND NOT granted AND $1=ANY(pg_blocking_pids(pid))
		) AS waiting`,[own.pid]);
		if (status.waiting) return;
		await setTimeout(10);
	}
	assert.fail('the competing writer did not wait on the shared occurrence lock');
}

test('handbook UC-25 and UC-28 verify the bound semester and commit a nonnegative award once', { skip:!requestsDatabaseUrl }, async t => {
	const pool = await fixture(t);
	await pool.query(`DO $$ BEGIN
		IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime') THEN CREATE ROLE app_runtime; END IF;
		IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_requests') THEN CREATE ROLE phase_c_requests; END IF;
	END $$`);
	await pool.query(readFileSync(new URL('../../../db/migrations/037_handbook_training_policy.sql',import.meta.url),'utf8'));
	await pool.query(readFileSync(new URL('../../../db/migrations/038_handbook_policy_localization.sql',import.meta.url),'utf8'));
	await pool.query(`INSERT INTO "Semester" VALUES (3,'Q12728','2027-09-01','2027-12-31');
		INSERT INTO "SemesterTrainingPolicy" VALUES
			(3,'${handbookPolicyKey}','${configuredPolicyRevision}','f7-manager','fixture approval','fixture publication','2027-05-01','2027-06-01');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,activated_at,weight,min_points,max_points,semester_cap)
			VALUES (1,3,'2027-08-31T17:00Z','2027-08-01T00:00Z',1,0,20,20)`);
	const proposal = { policyKey:handbookPolicyKey,ruleKey:'1.6.first-round' };
	const occurredAt = '2027-09-14T09:00:00+07:00';
	const http = await requestRecognitionHttp(pool,{ lifecycle:true,recognitionApproval:async () => ({
		occurrenceRef:'issuer:handbook-competition',occurredAt,legacyCategory:'academic',revision:'handbook-fixture',
		choices:[{ ruleKey:proposal.ruleKey,criterionId:'1',policyVersionId:'2',firstRoundCompleted:true },
			{ ruleKey:'6.4.failed-assessment',criterionId:'1',policyVersionId:'2' }],
	}) });
	t.after(http.close);
	http.setReferences({ ...defaultReferences,semester:{ id:'3',label:'Handbook term' },
		rules:[{ rule:proposal,label:'First round' }] });
	const { data: filing } = await http.json('/requests/filing-options?type=external_recognition&categoryCode=academic',200);
	assert.ok(filing.ruleChoices[0].display.vi.label);
	const draftKey = randomUUID();
	const { data: filed } = await http.json('/requests',201,put({ type:'external_recognition',draftKey,contextToken:filing.contextToken,
		proposedRule:proposal,categoryCode:'academic',subject:'Handbook external competition',description:'Verified external competition',
		uploadHandles:[await http.stage(draftKey)] }));
	const path = '/manager/appeals/'+filed.original.requestId;
	const opening = await http.json(path+'/review-context?view=open',200,{},manager);
	const { data: opened } = await http.json(path+'/open',200,put({ open:true },opening.response.headers.get('etag')),manager);
	const review = await http.json(path+'/review-context',200,{},manager);
	assert.deepEqual(review.data.policyChoices.map((choice: { rule: object }) => choice.rule),[proposal]);
	assert.deepEqual(review.data.policyChoices[0].display,filing.ruleChoices[0].display);
	const action = { action:'approve',type:'external_recognition',decisionToken:review.data.decisionToken,
		evidenceIds:[opened.detail.revisions[0].evidence[0].evidenceId],rule:proposal,verificationBasis:'Issuer evidence reviewed',
		ruleSelectionBasis:'First round completed',entitlementBasis:'Stable reviewed competition',
		occurrenceVerification:{ occurredAt,verificationBasis:'Issuer confirms date and first round',firstRoundCompleted:true } };
	const etag = review.response.headers.get('etag');
	await http.json(path+'/actions',422,put({ ...action,occurrenceVerification:{...action.occurrenceVerification,
		occurredAt:'2027-07-14T09:00:00+07:00'} },etag),manager);
	const command = put(action,etag);
	await http.json(path+'/actions',200,command,manager);
	assert.equal((await http.json(path+'/actions',200,command,manager)).data.replayed,true);
	assert.deepEqual((await pool.query(`SELECT m.policy_key,t.points_awarded::text,t.semester_id
		FROM "RecognitionEntitlement" m JOIN "TrainingScore" t USING (score_id)`)).rows,
		[{ policy_key:handbookPolicyKey,points_awarded:'5.00',semester_id:3 }]);
});

test('the shared comparator sees Recognition after waiting, including an equivalent later-term outcome', { skip:!requestsDatabaseUrl }, async t => {
	const pool = await fixture(t);
	const faculty = controlledTrainingEvidenceFaculty(({ actor }) => ({
		assigned:actor === manager,currentSemesterId:'2',historicalFaculty:new Map([[student,'F7']]),revision:'fixture history',
	}));
	const writer = new TrainingEvidenceLifecycle(pool,{ faculty,insertRuleEvidence });
	const row = (occurrenceRef: string, ruleKey: string): EvidenceReviewRow => ({
		studentId:student,group:'1.3.2.contestant',occurrenceRef,rowId:'1',inputRows:[1],expectedRevision:0,
		operation:'confirm',entry:{ kind:'rule',ruleKey },
	});
	const confirm = async (scope: typeof firstScope | typeof secondScope, candidate: EvidenceReviewRow) => {
		const review = await writer.createReview(manager,scope,[candidate]);
		return writer.confirm(manager,{ reviewId:review.reviewId,revision:review.revision,confirmationKey:randomUUID(),rowIds:['1'] });
	};

	await withTransaction(pool,async db => {
		const resolved = await readHistoricalTrainingPolicy(db,'1');
		assert(resolved.kind === 'resolved');
		const policy = resolved.policy;
		const claim = (ruleKey: string, semesterId: string, entitlementRef: string) => {
			const rule = policy.rules.get(ruleKey);
			assert(rule);
			return { ruleKey,semesterId,section:rule.section,group:rule.group,entitlementRef };
		};
		assert.equal(conflictsOnPolicyOccurrence([
			claim(participationRule,'1','fixture-contestant'),claim(prizeRule,'2','fixture-contestant'),
		],policy.revision),true);
		assert.equal(conflictsOnPolicyOccurrence([
			claim(participationRule,'1','fixture-contestant'),claim(prizeRule,'1','fixture-contestant'),
		],policy.revision),true);
		assert.equal(conflictsOnPolicyOccurrence([
			claim('1.3.1.participation','1','fixture-research-participant'),claim(prizeRule,'1','fixture-contestant'),
		],policy.revision),false);
	});

	await confirm(firstScope,row('fixture-uc22-first',participationRule));
	await withTransaction(pool,async db => {
		const resolved = await readHistoricalTrainingPolicy(db,'2');
		assert(resolved.kind === 'resolved');
		const conflicts = await findEvidenceOccurrenceConflicts(db,resolved.policy,secondScope,[row('fixture-uc22-first',prizeRule)],true);
		assert.deepEqual([...conflicts],['1']);
	});

	// Abort a trial physical write before staging the competing-writer repro.
	await assert.rejects(withTransaction(pool,async db => {
		await writeLegacyRecognition(db,'fixture-rollback');
		throw new Error('fixture rollback');
	}),/fixture rollback/);
	assert.equal((await pool.query('SELECT FROM "Recognition"')).rowCount,0);
	assert.equal((await pool.query('SELECT FROM "TrainingScore"')).rowCount,0);

	const occurrenceRef = 'fixture-recognition-first';
	const owner = await pool.connect();
	let contender: ReturnType<typeof confirm> | undefined;
	try {
		await owner.query('BEGIN');
		await lockTrainingPolicyOccurrences(owner,[policyOccurrenceKey(student,occurrenceRef)]);
		await writeLegacyRecognition(owner,occurrenceRef);
		contender = confirm(secondScope,row(occurrenceRef,prizeRule));
		void contender.catch(() => {});
		await waitOnOccurrence(owner);
		await owner.query('COMMIT');
	} finally {
		await owner.query('ROLLBACK');
		owner.release();
	}
	assert(contender);
	await assert.rejects(contender,{ code:'EVIDENCE_CONFLICT' });
	const { rows } = await pool.query(`SELECT r.semester_id AS semester,a.status,t.points_awarded::text AS points
		FROM "Recognition" r JOIN "TrainingScore" t USING (recognition_id) JOIN "Appeal" a USING (appeal_id)`);
	assert.deepEqual(rows,[{ semester:1,status:'approved',points:'5.00' }]);
	assert.equal((await pool.query('SELECT FROM "TrainingEvidenceEvent"')).rowCount,1);

	await pool.query(`UPDATE "Activity" SET scoring_semester_id=1,status='completed' WHERE activity_id='F7-ACT';
		INSERT INTO "ActivityScore" VALUES ('F7-ACT',1,5)`);
	await pool.query(`INSERT INTO "ActivityTrainingPolicy" VALUES
		('F7-ACT',1,$1,$2,'required_numeric_base',$3,1,1,'f7-manager','fixture-activity','fixture-publication','2026-06-01','2026-07-01')`,
	[policyKey,distinctEntitlementRevision,participationRule]);
	await withTransaction(pool,async db => {
		await db.query(`SELECT FROM "Activity" WHERE activity_id='F7-ACT' FOR UPDATE`);
		await lockTrainingPolicyOccurrences(db,[policyOccurrenceKey(student,'F7-ACT')]);
		await writeLegacyRecognition(db,'F7-ACT');
		const config = await readApprovedActivityBaseConfiguration(db,{ activityId:'F7-ACT',scoringSemesterId:'1' },true);
		assert(config?.mode === 'required_numeric_base');
		assert.equal(await findActivityBaseOccurrenceConflicts(db,config,[student],[],true),true);
		const scope = { kind:'activity',activityId:'F7-ACT',semesterId:'1' } as const;
		assert.deepEqual([...await findEvidenceOccurrenceConflicts(db,config.interpretation,scope,[{
			...row('F7-ACT',prizeRule),reason:'Attested contest outcome',
		}],true)],['1']);
		assert.equal((await findEvidenceOccurrenceConflicts(db,config.interpretation,scope,[{
			...row('F7-ACT','1.3.1.participation'),group:'1.3.1.participation',reason:'Attested separate research participation',
		}],true)).size,0);
	});
});

test('controlled UC-25 approval fails closed through retry and preserves the submitted historical term', { skip:!requestsDatabaseUrl }, async t => {
	const pool = await fixture(t);
	const http = await requestRecognitionHttp(pool,{ lifecycle:true });
	t.after(http.close);
	const proposedRule = { policyKey,ruleKey:participationRule };
	const references = { ...defaultReferences,rules:[{ rule:proposedRule,label:'Historical participation' }] };
	http.setReferences(references);
	const { data: filing } = await http.json('/requests/filing-options?type=external_recognition&categoryCode=academic',200);
	const draftKey = randomUUID();
	const submission = put({ type:'external_recognition',draftKey,contextToken:filing.contextToken,proposedRule,
		categoryCode:'academic',subject:'External competition participation',description:'Verified fixture description',
		uploadHandles:[await http.stage(draftKey)] });
	const { data: filed } = await http.json('/requests',201,submission);
	const id = filed.original.requestId;
	http.setReferences({ ...references,semester:{ id:'2',label:'Later current term' },revision:'fixture-later-term' });
	assert.equal((await http.json('/requests',201,submission)).data.replayed,true);

	const path = '/manager/appeals/'+id;
	const opening = await http.json(path+'/review-context?view=open',200,{},manager);
	const { data: opened } = await http.json(path+'/open',200,put({ open:true },opening.response.headers.get('etag')),manager);
	const review = await http.json(path+'/review-context',200,{},manager);
	assert.equal(review.data.decisionToken,undefined);
	assert.equal(review.data.duplicateReview.comparators,'essential_unavailable');
	const exact = put({ action:'approve',type:'external_recognition',decisionToken:'unavailable',
		rule:proposedRule,verificationBasis:'Fixture evidence reviewed',ruleSelectionBasis:'Historical approved participation',
		entitlementBasis:'One fixture occurrence',evidenceIds:[opened.detail.revisions[0].evidence[0].evidenceId],
		occurrenceVerification:{ occurredAt:'2026-09-14T09:00:00+07:00',verificationBasis:'Fixture issuer record' },
	},review.response.headers.get('etag'));
	const effects = async () => (await pool.query(`SELECT
		(SELECT count(*) FROM "Appeal") AS appeals,
		(SELECT count(*) FROM "Recognition") AS recognitions,
		(SELECT count(*) FROM "TrainingScore") AS scores,
		(SELECT count(*) FROM "ManagedRequestDecision") AS decisions,
		(SELECT count(*) FROM "RequestNoticeCorrelation") AS notices,
		(SELECT count(*) FROM "NotificationDelivery") AS delivery,
		(SELECT count(*) FROM "AuditLog") AS audit,
		(SELECT count(*) FROM "RequestReplayReceipt") AS receipts`)).rows[0];
	const before = await effects();
	for (let attempt = 0; attempt < 2; attempt++) {
		assert.equal((await http.json(path+'/actions',409,exact,manager)).code,'SCORING_CONFIGURATION_REQUIRED');
	}
	assert.equal(before.decisions,'0');
	assert.equal(before.recognitions,'0');
	assert.deepEqual(await effects(),before);
	const { data: detail } = await http.json('/requests/'+id,200);
	assert.equal(detail.request.semesterId,'1');
	assert.equal(detail.request.status,'under_review');
	assert.deepEqual(detail.revisions[0].proposedRule,proposedRule);
});

test('controlled UC-25 rechecks equivalent sources and commits distinct Recognition, replay and intent atomically',
	{ skip:!requestsDatabaseUrl }, async t => {
	const pool = await fixture(t);
	const research = '1.3.1.participation';
	const organizer = '1.3.2.organizer';
	const occurredAt = '2026-09-14T09:00:00.123456+07:00';
	let authorityAvailable = true;
	const http = await requestRecognitionHttp(pool,{ lifecycle:true,recognitionApproval:async (_db,{ head,assignment }) =>
		authorityAvailable && head.ownerId === student && assignment.managerId === manager && head.semesterId === 1 ? {
			occurrenceRef:'issuer:controlled-competition',occurredAt,legacyCategory:'academic',revision:'fixture-verification',
			choices:[participationRule,prizeRule,research,organizer].map(ruleKey => ({ ruleKey,criterionId:'1',policyVersionId:'1' })),
		} : null });
	t.after(http.close);
	const proposal = { policyKey,ruleKey:participationRule };
	const references = { ...defaultReferences,rules:[{ rule:proposal,label:'Historical participation' }] };
	http.setReferences(references);
	const file = async () => {
		const { data: filing } = await http.json('/requests/filing-options?type=external_recognition&categoryCode=academic',200);
		const draftKey = randomUUID();
		const { data: filed } = await http.json('/requests',201,put({ type:'external_recognition',draftKey,contextToken:filing.contextToken,
			proposedRule:proposal,categoryCode:'academic',subject:'External independent contribution',description:'One verified contribution',
			uploadHandles:[await http.stage(draftKey)] }));
		const path = '/manager/appeals/'+filed.original.requestId;
		const opening = await http.json(path+'/review-context?view=open',200,{},manager);
		const { data: opened } = await http.json(path+'/open',200,put({ open:true },opening.response.headers.get('etag')),manager);
		return {
			id:filed.original.requestId,evidenceId:opened.detail.revisions[0].evidence[0].evidenceId,
			context:() => http.json(path+'/review-context',200,{},manager),
			act:(status:number,request:RequestInit,actor=manager) => http.json(path+'/actions',status,request,actor),
		};
	};
	const makeCommand = (decisionToken:string,evidenceId:string,ruleKey:string) => ({
		action:'approve',type:'external_recognition',decisionToken,evidenceIds:[evidenceId],rule:{ policyKey,ruleKey },
		verificationBasis:'Verified the attached issuer evidence',ruleSelectionBasis:'Evidence establishes the separate research contribution',
		entitlementBasis:'One qualifying external contribution',occurrenceVerification:{ occurredAt,verificationBasis:'Issuer record identifies the instant' },
	});
	const request = await file();
	const duplicate = await file();
	const distinct = await file();
	const first = await request.context();
	assert(first.data.decisionToken);
	http.setReferences({ ...references,semester:{ id:'2',label:'Later current term' },revision:'new current term' });
	const faculty = controlledTrainingEvidenceFaculty(({ actor }) => ({
		assigned:actor === manager,currentSemesterId:'2',historicalFaculty:new Map([[student,'F7']]),revision:'fixture history',
	}));
	const writer = new TrainingEvidenceLifecycle(pool,{ faculty,insertRuleEvidence });
	const row: EvidenceReviewRow = {
		studentId:student,group:'1.3.2.contestant',occurrenceRef:'issuer:controlled-competition',rowId:'1',inputRows:[1],
		expectedRevision:0,operation:'confirm',entry:{ kind:'rule',ruleKey:participationRule },
	};
	const review = await writer.createReview(manager,firstScope,[row]);
	const winner = await pool.connect();
	let contender: ReturnType<typeof request.act> | undefined;
	try {
		await winner.query('BEGIN');
		await writer.confirmInTransaction(winner,manager,{ reviewId:review.reviewId,revision:review.revision,
			confirmationKey:randomUUID(),rowIds:['1'] });
		contender = request.act(412,put(makeCommand(first.data.decisionToken,request.evidenceId,research),first.response.headers.get('etag')));
		void contender.catch(() => {});
		await waitOnOccurrence(winner);
		await winner.query('COMMIT');
	} finally {
		await winner.query('ROLLBACK');
		winner.release();
	}
	await contender;
	const fresh = await request.context();
	assert.equal(fresh.data.policyChoices[0].semesterId,'1');
	const tag = fresh.response.headers.get('etag');
	await request.act(409,put(makeCommand(fresh.data.decisionToken,request.evidenceId,prizeRule),tag));
	const command = makeCommand(fresh.data.decisionToken,request.evidenceId,research);
	await request.act(422,put({ ...command,occurrenceVerification:{ ...command.occurrenceVerification,occurredAt:'2026-09-14' } },tag));
	await request.act(404,put({ ...command,evidenceIds:[duplicate.evidenceId] },tag));
	authorityAvailable = false;
	assert.equal((await request.context()).data.decisionToken,undefined);
	await request.act(409,put(command,tag));
	authorityAvailable = true;

	const snapshot = async () => (await pool.query(`SELECT
		(SELECT count(*)::int FROM "Appeal") AS appeals,
		(SELECT count(*)::int FROM "RecognitionRequestDetail") AS legacy_details,
		(SELECT count(*)::int FROM "Recognition") AS recognized,
		(SELECT count(*)::int FROM "RecognitionEntitlement") AS mapped,
		(SELECT count(*)::int FROM "TrainingScore") AS scores,
		(SELECT count(*)::int FROM "ManagedRequestDecision") AS decisions,
		(SELECT count(*)::int FROM "ManagedRequestAssignment" WHERE ended_at IS NOT NULL) AS closed,
		(SELECT count(*)::int FROM "RequestNoticeCorrelation") AS notices,
		(SELECT count(*)::int FROM "Notification") AS notifications,
		(SELECT count(*)::int FROM "NotificationDelivery") AS deliveries,
		(SELECT count(*)::int FROM "AuditLog") AS audits,
		(SELECT count(*)::int FROM "RequestReplayReceipt") AS receipts`)).rows[0];
	const before = await snapshot();
	await pool.query(`CREATE FUNCTION reject_recognition_receipt() RETURNS trigger LANGUAGE plpgsql AS
		$$BEGIN RAISE EXCEPTION 'fixture cannot store approval receipt'; END$$;
		CREATE TRIGGER reject_recognition_receipt BEFORE INSERT ON "RequestReplayReceipt"
		FOR EACH ROW WHEN (NEW.operation='approve') EXECUTE FUNCTION reject_recognition_receipt()`);
	const key = randomUUID();
	const exact = put(command,tag,key);
	await request.act(500,exact);
	assert.deepEqual(await snapshot(),before);
	assert.equal((await http.json('/requests/'+request.id,200)).data.request.status,'under_review');
	await pool.query('DROP TRIGGER reject_recognition_receipt ON "RequestReplayReceipt"');
	const { data: committed } = await request.act(200,exact);
	assert.equal(committed.current.status,'approved');
	const after = await snapshot();
	assert.deepEqual(after,Object.fromEntries(Object.entries(before).map(([field,value]) => [field,Number(value)+1])));
	const replay = await request.act(200,exact);
	assert.equal(replay.data.replayed,true);
	assert.deepEqual(replay.data.original,committed.original);
	await request.act(409,put({ ...command,verificationBasis:'Changed Manager judgment' },tag,key));
	await request.act(404,exact,'f7-other');
	assert.deepEqual(await snapshot(),after);

	for (const extra of [duplicate,distinct]) {
		const current = await extra.context();
		await extra.act(409,put(makeCommand(current.data.decisionToken,extra.evidenceId,research),current.response.headers.get('etag')));
	}
	const { rows:[stored] } = await pool.query(`SELECT r.semester_id AS semester,r.occurred_at::text AS occurrence,
		r.appeal_id::text AS appeal,m.rule_key,m.occurrence_ref,m.entitlement_ref,t.points_awarded::text AS points,
		d.basis,d.effect_ref,r.recognition_id::text AS recognition
		FROM "Recognition" r JOIN "TrainingScore" t USING(recognition_id)
		JOIN "RecognitionEntitlement" m USING(score_id)
		JOIN "ManagedRequestDecision" d ON d.effect_ref='recognition:'||r.recognition_id`);
	assert.equal(stored.semester,1);
	assert.match(stored.occurrence,/\.123456/);
	assert.equal(stored.rule_key,research);
	assert.equal(stored.points,'5.00');
	assert.equal(stored.entitlement_ref,policyOccurrenceEntitlementRef(student,stored.occurrence_ref,'1.3.1.participation'));
	assert.deepEqual(stored.basis.originalProposal,proposal);
	assert.equal(stored.basis.ruleSelectionBasis,command.ruleSelectionBasis);
	assert.equal(stored.effect_ref,'recognition:'+stored.recognition);
	assert.equal((await http.json('/requests',200)).data.items.length,3);
	await http.json('/requests/'+stored.appeal,404);

	const later = await writer.createReview(manager,secondScope,[{ ...row,group:'1.3.1.participation',entry:{ kind:'rule',ruleKey:research } }]);
	await assert.rejects(writer.confirm(manager,{ reviewId:later.reviewId,revision:later.revision,confirmationKey:randomUUID(),rowIds:['1'] }),
		{ code:'EVIDENCE_CONFLICT' });

	const distinctContext = await distinct.context();
	const distinctCommand = { ...makeCommand(distinctContext.data.decisionToken,distinct.evidenceId,organizer),
		ruleSelectionBasis:'The issuer separately verifies organizer responsibilities' };
	assert.equal((await distinct.act(200,put(distinctCommand,distinctContext.response.headers.get('etag')))).data.current.status,'approved');
	const { rows: entitlements } = await pool.query(`SELECT rule_key,occurrence_ref,entitlement_ref
		FROM "RecognitionEntitlement" ORDER BY rule_key`);
	assert.deepEqual(entitlements.map(item => item.rule_key),[research,organizer]);
	assert.equal(new Set(entitlements.map(item => item.occurrence_ref)).size,1);
	assert.equal(new Set(entitlements.map(item => item.entitlement_ref)).size,2);
});
