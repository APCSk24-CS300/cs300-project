import { reviewedEvidencePublication } from '../../src/services/TrainingAssessmentPublisher.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import type { Pool } from 'pg';
import { readEffectiveTrainingEvidence, readTrainingEvidenceIdentity } from '../../src/repositories/TrainingEvidenceRepository.ts';
import { nonActivityResultRef, type NonActivityAppealAuthority } from '../../src/services/NonActivityAppealApproval.ts';
import type { AppealAuthority } from '../../src/services/AppealFilingService.ts';
import { controlledTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import { evidenceHeaders, TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import { configuredPolicyRevision, handbookPolicyKey, interpretationRevision, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import type { RequestSchemas } from '../../src/services/RequestInputs.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { requestRecognitionHttp } from '../helpers/requestRecognitionHttp.ts';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture } from '../helpers/requestsPostgres.ts';

const manager = 'f7-manager';
const student = 'f7-s1';
const scope = { kind:'faculty',facultyId:'HIST',semesterId:'1' } as const;
const root = '/manager/training-score-evidence';
const survey = '2.4.survey';
const donation = '4.1.blood';
const orientation = 'orientation';
const subjects = {
	survey:{ group:survey,ruleKeys:[survey] },
	donation:{ group:donation,ruleKeys:[donation],occurrenceRef:'verified-donation-1' },
	orientation:{ group:orientation,ruleKeys:[],statusValues:{ fulfilled:'completed' as const,incomplete:'mandatory_not_completed' as const } },
};
const surveyEntry = (operation: 'record_missing'|'correct', requestedPoints: number): RequestSchemas['UC22RecordChange'] => ({
	operation,value:{ kind:'rule',rule:{ policyKey,ruleKey:survey },requestedPoints },
});
const write = (body: object, etag?: string | null, key = randomUUID()) => ({
	method:'POST',body:JSON.stringify(body),headers:{
		'Content-Type':'application/json','Idempotency-Key':key,...(etag && { 'If-Match':etag }),
	},
});

async function fixture(t: TestContext, handbook = false) {
	const { pool,close } = await requestsFixture();
	t.after(close);
	await applyRequestsMigration(pool);
	await pool.query(`INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('HIST','HIST','Historical faculty');
		INSERT INTO "Semester" VALUES (2,'Q22627','2027-01-01','2027-04-30');
		INSERT INTO "RoleAllowedPermission" (role_id,permission_code) VALUES (41,'score.submit') ON CONFLICT DO NOTHING;
		INSERT INTO "UserPermission"(user_id,permission_id) VALUES ('f7-manager',53) ON CONFLICT DO NOTHING`);
	if (handbook) {
		await pool.query(`DO $$ BEGIN
			IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime') THEN CREATE ROLE app_runtime; END IF;
			IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_requests') THEN CREATE ROLE phase_c_requests; END IF;
		END $$`);
		await pool.query(readFileSync(new URL('../../../db/migrations/037_handbook_training_policy.sql',import.meta.url),'utf8'));
		await pool.query(readFileSync(new URL('../../../db/migrations/038_handbook_policy_localization.sql',import.meta.url),'utf8'));
	}
	await pool.query(`INSERT INTO "SemesterTrainingPolicy" VALUES
		(1,$1,$2,'f7-manager','historical','historical','2026-04-01','2026-05-01')`,
		handbook ? [handbookPolicyKey,configuredPolicyRevision] : [policyKey,interpretationRevision]);
	const availableSubjects = handbook ? {
		donation:{ group:'6.4',ruleKeys:['6.4.failed-assessment','6.4.incomplete-attendance'],occurrenceRef:'verified-orientation-1' },
	} : subjects;
	let historyAvailable = true;
	const faculty = controlledTrainingEvidenceFaculty(({ actor,facultyId }) =>
		historyAvailable ? { assigned:actor === manager && facultyId === scope.facultyId,currentSemesterId:'2',
			revision:'controlled-historical-membership',historicalFaculty:new Map([[student,scope.facultyId]]) } : null);
	// The UC-22 and UC-33 fixtures share the same owner-authorized materialization.
	const publication = reviewedEvidencePublication(async () => 'controlled-uc33-publication');
	const http = await requestRecognitionHttp(pool,{
		lifecycle:true,
		nonActivityApproval:{
			faculty,...publication,
			subject:async (_db,input) => {
				if (input.actor !== manager || input.studentId !== student || input.semesterId !== '1' ||
					!Object.hasOwn(availableSubjects,input.subjectRef)) return null;
				return { ...availableSubjects[input.subjectRef as keyof typeof availableSubjects],facultyId:scope.facultyId,revision:'controlled-subject-v1' };
			},
		},
		filingSubjects:async (db,actor,term) => {
			if (actor !== student || term !== '1') return [];
			const options: NonNullable<Awaited<ReturnType<AppealAuthority['subjects']>>> = [];
			for (const [subjectRef,identity] of Object.entries(availableSubjects)) {
				const existing = await readTrainingEvidenceIdentity(db,scope,{ studentId:student,...identity });
				const record: RequestSchemas['EffectiveRecordContext'] = existing?.status === 'confirmed' ? {
					state:'recorded',ref:nonActivityResultRef(existing.recordId),revision:String(existing.revision),
					...(existing.points !== null && { effectivePoints:String(existing.points) }),
				} : existing?.status === 'revoked' ? {
					state:'revoked',ref:nonActivityResultRef(existing.recordId),revision:String(existing.revision),
				} : { state:existing?.status === 'unknown' ? 'unknown' : 'missing' };
				options.push({ subject:{ subjectRef,label:subjectRef,kind:subjectRef === 'donation' ? 'occurrence'
					: subjectRef === 'orientation' ? 'status' : 'semester_assessment' },record });
			}
			return options;
		},
	});
	t.after(http.close);
	const scoring = new TrainingEvidenceReviewService(pool,{ faculty,...publication });
	const uc22 = await function7Http(pool,undefined,undefined,undefined,scoring);
	t.after(uc22.close);
	const manual = (input: object) => uc22.call('POST',root+'/previews',201,{
		data:{ scope:{ ...scope,kind:'non_activity' },rows:[{ studentNumber:student,action:'record',...input }] },
	});
	const csvSurvey = (points: number) => {
		const fields: Partial<Record<(typeof evidenceHeaders)[number], string | number>> = {
			studentNumber:student,groupKey:survey,action:'record',kind:'rule',ruleKey:survey,points,
		};
		const csv = evidenceHeaders.join(',') + '\n' + evidenceHeaders.map(field => fields[field] ?? '').join(',') + '\n';
		const data = new FormData();
		data.set('kind','non_activity');
		data.set('facultyId',scope.facultyId);
		data.set('semesterId',scope.semesterId);
		data.set('file',new Blob([csv],{ type:'text/csv' }),'batch.csv');
		return uc22.call('POST',root+'/previews',201,{ data });
	};
	const confirm = (preview: Awaited<ReturnType<typeof manual>>, code = 200) =>
		uc22.call('POST',root+'/previews/'+preview.body.data.previewId+'/confirm',code,{
			etag:preview.etag,headers:{ 'Idempotency-Key':randomUUID() },
			data:{ confirmedRowIds:['1'],acknowledgeCorrectionsAndRevocations:true },
		});
	const file = async (subject: keyof typeof subjects, claim: 'missing'|'incorrect'|'revoke' = 'missing') => {
		const path = '/requests/filing-options?type=non_activity_score_appeal&semesterId=1&policySubjectRef='+subject;
		const { data } = await http.json(path,200);
		const draftKey = randomUUID();
		const { data: filed } = await http.json('/requests',201,write({ type:'non_activity_score_appeal',semesterId:'1',
			policySubjectRef:subject,claim,draftKey,contextToken:data.contextToken,description:'Historical score appeal',
			...(data.selectedRecord.ref && { disputedResultRef:data.selectedRecord.ref }),
			uploadHandles:[await http.stage(draftKey)] }));
		const id = filed.original.requestId as string;
		const reviewPath = '/manager/appeals/'+id;
		const opening = await http.json(reviewPath+'/review-context?view=open',200,{},manager);
		const { data: opened } = await http.json(reviewPath+'/open',200,write({ open:true },opening.response.headers.get('etag')),manager);
		const evidenceId = opened.detail.revisions[0].evidence[0].evidenceId as string;
		const context = () => http.json(reviewPath+'/review-context',200,{},manager);
		const act = (code: number, init: RequestInit, actor = manager) => http.json(reviewPath+'/actions',code,init,actor);
		return { id,evidenceId,context,act };
	};
	const snapshot = async () => (await pool.query(`SELECT
		(SELECT count(*)::int FROM "TrainingEvidenceReview") AS reviews,
		(SELECT count(*)::int FROM "TrainingEvidenceEvent") AS events,
		(SELECT to_jsonb(s) FROM "TrainingEvidenceState" s WHERE group_key='2.4.survey') AS survey,
		(SELECT count(*)::int FROM "TrainingPolicyEvidence") AS payloads,
		(SELECT count(*)::int FROM "ManagedRequestDecision") AS decisions,
		(SELECT count(*)::int FROM "ManagedRequestAssignment" WHERE ended_at IS NOT NULL) AS closed,
		(SELECT count(*)::int FROM "AuditLog") AS audits,
		(SELECT count(*)::int FROM "RequestNoticeCorrelation") AS notices,
		(SELECT count(*)::int FROM "Notification") AS notifications,
		(SELECT count(*)::int FROM "NotificationDelivery") AS deliveries,
		(SELECT count(*)::int FROM "RequestReplayReceipt") AS receipts`)).rows[0];
	return { pool,http,manual,csvSurvey,confirm,file,snapshot,setHistory:(available: boolean) => { historyAvailable = available; } };
}

const approve = (context: { decisionToken: string }, evidenceId: string, recordChange: RequestSchemas['UC22RecordChange']) => ({
	action:'approve',type:'non_activity_score_appeal',decisionToken:context.decisionToken,evidenceIds:[evidenceId],
	verificationBasis:'Verified the historical evidence and shared subject',recordChange,
});
const reflected = (command: ReturnType<typeof approve>, relatedResultRef: string) => ({
	...command,action:'reject',disposition:'already_reflected',reason:'Already reflected',relatedResultRef,
});

test('handbook UC-33 approves a signed deduction in the existing evidence ledger', { skip:!requestsDatabaseUrl }, async t => {
	const { pool,file,snapshot } = await fixture(t,true);
	const request = await file('donation');
	const review = await request.context();
	const etag = review.response.headers.get('etag');
	const change = { operation:'record_missing',occurrenceBasis:'Verified the orientation round and failed assessment in semester 1',
		value:{ kind:'rule',rule:{ policyKey:handbookPolicyKey,ruleKey:'6.4.failed-assessment' },requestedPoints:-10 },
	} as const;
	const command = write(approve(review.data,request.evidenceId,change),etag);
	const first = await request.act(200,command);
	const committed = await snapshot();
	const replay = await request.act(200,command);
	assert.equal(replay.data.replayed,true);
	assert.deepEqual(replay.data.original,first.data.original);
	assert.deepEqual(await snapshot(),committed);
	const persisted = await readEffectiveTrainingEvidence(pool,student,'1');
	assert.equal(persisted.length,1);
	assert.equal(persisted[0].points,-10);
	assert.equal(persisted[0].ruleKey,change.value.rule.ruleKey);
	assert.equal((await pool.query('SELECT FROM "TrainingScore"')).rowCount,0);
});

async function race<T,U>(pool: Pool, table: 'TrainingEvidenceEvent'|'RequestNoticeCorrelation',
	first: () => Promise<T>, second: () => Promise<U>) {
	await pool.query(`CREATE FUNCTION hold_uc33_writer() RETURNS trigger LANGUAGE plpgsql AS
		$$BEGIN PERFORM pg_advisory_xact_lock(764029); RETURN NEW; END$$;
		CREATE TRIGGER hold_uc33_writer BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION hold_uc33_writer()`);
	const gate = await pool.connect();
	const waitFor = async (pid: number) => {
		for (let attempt = 0; attempt < 150; attempt++) {
			const { rows:[waiting] } = await gate.query<{ pid:number }>(`SELECT pid FROM pg_stat_activity
				WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))`,[pid]);
			if (waiting) return waiting.pid;
			await setTimeout(10);
		}
		throw new Error('Expected the paired writer to wait on the shared lock');
	};
	let winner: Promise<T> | undefined;
	let contender: Promise<U> | undefined;
	try {
		const { rows:[self] } = await gate.query<{ pid:number }>('SELECT pg_backend_pid() AS pid, pg_advisory_lock(764029)');
		winner = first();
		void winner.catch(() => {});
		const writerPid = await waitFor(self.pid);
		contender = second();
		void contender.catch(() => {});
		await waitFor(writerPid);
	} finally {
		await gate.query('SELECT pg_advisory_unlock(764029)');
		gate.release();
		await pool.query(`DROP TRIGGER hold_uc33_writer ON "${table}"; DROP FUNCTION hold_uc33_writer()`);
	}
	return Promise.all([winner!,contender!]);
}

test('UC-22 direct entry wins the first-write lock and verified zero can be Already reflected', { skip:!requestsDatabaseUrl }, async t => {
	const { pool,http,manual,confirm,file,snapshot,setHistory } = await fixture(t);
	const request = await file('survey');
	const missing = await request.context();
	assert.deepEqual(missing.data.effectiveRecord,{ state:'missing' });
	assert.equal(missing.data.relatedResultRef,undefined);
	const command = approve(missing.data,request.evidenceId,surveyEntry('record_missing',0));
	const tag = missing.response.headers.get('etag');
	await request.act(409,write(reflected(command,'no-verified-result'),tag));
	setHistory(false);
	const protectedContext = await request.context();
	assert.deepEqual(protectedContext.data.effectiveRecord,{ state:'unavailable' });
	assert.equal(protectedContext.data.decisionToken,undefined);
	await request.act(412,write(command,tag));
	setHistory(true);
	const draft = await manual({ groupKey:survey,value:{ kind:'rule',ruleKey:survey,points:0 } });
	assert.equal(draft.body.data.items[0].disposition,'ready');
	await race(pool,'TrainingEvidenceEvent',() => confirm(draft),() => request.act(412,write(command,tag)));
	const current = await request.context();
	assert.equal(current.data.effectiveRecord.state,'recorded');
	assert.equal(current.data.effectiveRecord.effectivePoints,'0');
	assert.equal(current.data.effectiveRecord.revision,'1');
	const currentTag = current.response.headers.get('etag');
	const reflectedZero = reflected(approve(current.data,request.evidenceId,surveyEntry('record_missing',0)),current.data.relatedResultRef);
	await request.act(409,write({ ...reflectedZero,recordChange:surveyEntry('record_missing',7) },currentTag));
	await request.act(409,write(approve(current.data,request.evidenceId,surveyEntry('record_missing',0)),currentTag));
	const exact = write(reflectedZero,currentTag);
	const before = await snapshot();
	assert.equal((await request.act(200,exact)).data.current.status,'rejected');
	const after = await snapshot();
	assert.deepEqual(after,{ ...before,decisions:before.decisions+1,closed:before.closed+1,audits:before.audits+1,
		notices:before.notices+1,notifications:before.notifications+1,deliveries:before.deliveries+1,receipts:before.receipts+1 });
	assert.equal((await request.act(200,exact)).data.replayed,true);
	assert.deepEqual(await snapshot(),after);
	const detail = await http.json('/requests/'+request.id,200);
	assert.equal(detail.data.decision.relatedResultRef,current.data.relatedResultRef);
	assert.equal(detail.data.decision.disposition,'already_reflected');
	const { rows:[stored] } = await pool.query('SELECT effect_ref,basis FROM "ManagedRequestDecision"');
	assert.equal(stored.effect_ref,null);
	assert.equal(stored.basis.before.points,0);
	assert.equal(stored.basis.before.revision,1);
	assert.equal(stored.basis.scope.facultyId,scope.facultyId);
});

test('UC-33 wins against batch, corrects and revokes the same identity, and rolls back every required write', { skip:!requestsDatabaseUrl }, async t => {
	const { pool,http,manual,csvSurvey,confirm,file,snapshot } = await fixture(t);
	const request = await file('survey');
	const context = await request.context();
	const command = approve(context.data,request.evidenceId,surveyEntry('record_missing',5));
	const tag = context.response.headers.get('etag');
	const batch = await csvSurvey(7);
	assert.equal(batch.body.data.items[0].disposition,'ready');
	const exact = write(command,tag);
	await pool.query(`CREATE FUNCTION reject_uc33_receipt() RETURNS trigger LANGUAGE plpgsql AS
		$$BEGIN RAISE EXCEPTION 'fixture cannot store approval receipt'; END$$;
		CREATE TRIGGER reject_uc33_receipt BEFORE INSERT ON "RequestReplayReceipt"
		FOR EACH ROW WHEN (NEW.operation='approve') EXECUTE FUNCTION reject_uc33_receipt()`);
	const before = await snapshot();
	await request.act(500,exact);
	assert.deepEqual(await snapshot(),before);
	assert.equal((await http.json('/requests/'+request.id,200)).data.request.status,'under_review');
	await pool.query('DROP TRIGGER reject_uc33_receipt ON "RequestReplayReceipt"');

	const [first] = await race(pool,'RequestNoticeCorrelation',() => request.act(200,exact),() => confirm(batch,409));
	assert.equal(first.data.current.status,'approved');
	const committed = await snapshot();
	assert.equal(committed.reviews,before.reviews+1);
	assert.equal(committed.events,1);
	assert.equal(committed.payloads,1);
	assert.deepEqual((await request.act(200,exact)).data.original,first.data.original);
	await request.act(409,write({ ...command,verificationBasis:'Changed basis' },tag,exact.headers['Idempotency-Key']));
	assert.deepEqual(await snapshot(),committed);

	const correction = await file('survey','incorrect');
	const reviewed = await correction.context();
	const priorId = committed.survey.record_id as string;
	assert.equal(reviewed.data.effectiveRecord.ref,nonActivityResultRef(priorId));
	const direct = await manual({ groupKey:survey,action:'correct',recordId:priorId,expectedRevision:1,reason:'Verified newer values',
		value:{ kind:'rule',ruleKey:survey,points:6 } });
	await confirm(direct);
	await correction.act(412,write(approve(reviewed.data,correction.evidenceId,surveyEntry('correct',8)),reviewed.response.headers.get('etag')));
	const fresh = await correction.context();
	assert.equal(fresh.data.effectiveRecord.revision,'2');
	const correctionAttempt = write(approve(fresh.data,correction.evidenceId,surveyEntry('correct',8)),fresh.response.headers.get('etag'));
	await pool.query(`CREATE TRIGGER reject_uc33_receipt BEFORE INSERT ON "RequestReplayReceipt"
		FOR EACH ROW WHEN (NEW.operation='approve') EXECUTE FUNCTION reject_uc33_receipt()`);
	const beforeCorrection = await snapshot();
	await correction.act(500,correctionAttempt);
	assert.deepEqual(await snapshot(),beforeCorrection);
	await pool.query('DROP TRIGGER reject_uc33_receipt ON "RequestReplayReceipt"');
	await correction.act(200,correctionAttempt);
	const revoke = await file('survey','revoke');
	const duplicate = await file('survey','revoke');
	const existing = await revoke.context();
	assert.equal(existing.data.effectiveRecord.effectivePoints,'8');
	await revoke.act(200,write(approve(existing.data,revoke.evidenceId,{ operation:'revoke' }),existing.response.headers.get('etag')));
	const revoked = await duplicate.context();
	assert.deepEqual(revoked.data.effectiveRecord,{ state:'revoked',ref:nonActivityResultRef(priorId),revision:'4' });
	const beforeDuplicate = await snapshot();
	await duplicate.act(200,write(reflected(approve(revoked.data,duplicate.evidenceId,{ operation:'revoke' }),
		revoked.data.relatedResultRef),revoked.response.headers.get('etag')));
	assert.equal((await snapshot()).events,beforeDuplicate.events);
	assert.equal((await snapshot()).reviews,beforeDuplicate.reviews);
	assert.deepEqual(await readEffectiveTrainingEvidence(pool,student,'1'),[]);
	const { rows: history } = await pool.query(`SELECT revision,previous_revision,operation,points,record_id,audit_id
		FROM "TrainingEvidenceEvent" ORDER BY revision`);
	assert.deepEqual(history.map(row => [row.revision,row.previous_revision,row.operation,row.points,row.record_id]),
		[[1,null,'confirm',5,priorId],[2,1,'correct',6,priorId],[3,2,'correct',8,priorId],[4,3,'revoke',null,priorId]]);
	assert(history.every(row => row.audit_id));
	const { rows: decisions } = await pool.query(`SELECT effect_ref,basis FROM "ManagedRequestDecision" WHERE outcome='approved' ORDER BY request_id`);
	assert.deepEqual(decisions.map(row => [row.effect_ref,row.basis.before?.revision ?? null,row.basis.after.revision]),
		[[nonActivityResultRef(priorId)+':1',null,1],[nonActivityResultRef(priorId)+':3',2,3],[nonActivityResultRef(priorId)+':4',3,4]]);
	assert(decisions.every(row => row.basis.afterProof.reviewId && row.basis.afterProof.auditId));
	assert.equal((await pool.query('SELECT FROM "Appeal"')).rowCount,0);
});

test('UC-33 uses the verified occurrence and status identities supplied by the historical owner', { skip:!requestsDatabaseUrl }, async t => {
	const { pool,manual,confirm,file } = await fixture(t);
	const request = await file('donation');
	const context = await request.context();
	const change = { operation:'record_missing',value:{ kind:'rule',rule:{ policyKey,ruleKey:donation } } } as const;
	await request.act(422,write(approve(context.data,request.evidenceId,change),context.response.headers.get('etag')));
	await request.act(200,write(approve(context.data,request.evidenceId,{ ...change,occurrenceBasis:'Issuer verified this donation' }),
		context.response.headers.get('etag')));
	const occurrence = await readTrainingEvidenceIdentity(pool,scope,{ studentId:student,...subjects.donation });
	assert(occurrence);
	assert.equal(occurrence.points,5);
	assert.equal(occurrence.occurrenceRef,subjects.donation.occurrenceRef);

	const status = await file('orientation');
	const reviewed = await status.context();
	const unknown = await manual({ groupKey:orientation,value:{ kind:'status',status:'unknown' } });
	await confirm(unknown);
	const current = await status.context();
	assert.deepEqual(current.data.effectiveRecord,{ state:'unknown' });
	assert.equal(current.data.decisionToken,undefined);
	await status.act(412,write(approve(reviewed.data,status.evidenceId,{
		operation:'record_missing',value:{ kind:'status',statusValueRef:'fulfilled' },
	}),reviewed.response.headers.get('etag')));
	const statusIdentity = { studentId:student,group:orientation };
	const unknownRecord = await readTrainingEvidenceIdentity(pool,scope,statusIdentity);
	assert(unknownRecord);
	await confirm(await manual({ groupKey:orientation,action:'correct',recordId:unknownRecord.recordId,
		expectedRevision:1,reason:'Verified the current status',value:{ kind:'status',status:'mandatory_not_completed' } }));
	const correction = await file('orientation','incorrect');
	const statusContext = await correction.context();
	assert.equal(statusContext.data.effectiveRecord.statusValueRef,'incomplete');
	await correction.act(200,write(approve(statusContext.data,correction.evidenceId,{
		operation:'correct',value:{ kind:'status',statusValueRef:'fulfilled' },
	}),statusContext.response.headers.get('etag')));
	const corrected = await readTrainingEvidenceIdentity(pool,scope,statusIdentity);
	assert.deepEqual([corrected?.recordId,corrected?.revision,corrected?.entry],
		[unknownRecord.recordId,3,{ kind:'orientation',status:'completed' }]);
});
