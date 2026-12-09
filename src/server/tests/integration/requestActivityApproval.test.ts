import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import type { Pool } from 'pg';
import { withTransaction, writeAudit } from '../../src/repositories/AdminAudit.ts';
import { attendanceSessionCards } from '../../src/repositories/AttendanceListRepository.ts';
import { readParticipationListVersion, recordParticipationListVersion } from '../../src/repositories/ParticipationListVersionRepository.ts';
import { ParticipationVerificationService, readOfficialParticipationReview } from '../../src/services/ParticipationVerificationService.ts';
import { interpretationRevision, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { seedConfirmationFixture } from '../helpers/function7C2bFixture.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { requestRecognitionHttp } from '../helpers/requestRecognitionHttp.ts';
import { applyActivityAppealCompatibility, applyRequestsMigration, requestsDatabaseUrl, requestsFixture } from '../helpers/requestsPostgres.ts';

const activity = 'F7-ACT';
const manager = 'f7-manager';
const rule = '1.3.2.participation';
const optionsPath = '/requests/filing-options?type=activity_score_appeal&activityId=' + activity;
const write = (body: object, etag?: string | null, key = randomUUID()) => ({
	method:'POST',body:JSON.stringify(body),headers:{
		'Content-Type':'application/json','Idempotency-Key':key,...(etag && { 'If-Match':etag }),
	},
});

async function fixture(t: TestContext) {
	const { pool,close } = await requestsFixture();
	t.after(close);
	await seedConfirmationFixture(pool);
	await applyRequestsMigration(pool);
	await applyActivityAppealCompatibility(pool);
	await pool.query('UPDATE "ActivityScore" SET base_points=5 WHERE activity_id=$1',[activity]);
	await pool.query(`
		INSERT INTO "SemesterTrainingPolicy" VALUES
			(1,$1,$2,'f7-manager','historical','historical','2026-04-01','2026-05-01');
	`,[policyKey,interpretationRevision]);
	await pool.query(`
		INSERT INTO "ActivityTrainingPolicy" VALUES
			($1,1,$2,$3,'required_numeric_base',$4,1,1,'f7-manager','fixture-activity','fixture-publication','2026-06-01','2026-07-01');
	`,[activity,policyKey,interpretationRevision,rule]);

	const http = await requestRecognitionHttp(pool,{ lifecycle:true,activityApproval:true });
	t.after(http.close);
	http.setOfficial('function7');
	const verify = new ParticipationVerificationService(pool,'approved_binding');
	const attendance = await function7Http(pool,undefined,undefined,verify);
	t.after(attendance.close);
	const save = async (session: number, ids: string[], operation:'create'|'replace' = 'create') => {
		const path = '/manager/attendance-result/activities/'+activity+'/sessions/'+session+'/previews';
		const preview = await attendance.call('POST',path,201,{ data:{ operation,registrationIds:ids } });
		await attendance.call('POST','/manager/attendance-result/previews/'+preview.body.data.previewId+'/confirm',200,{
			etag:preview.etag,data:{ confirmed:true,acknowledgeDestructive:true,reason:'Evidence for controlled approval' },
		});
	};
	const proposal = () => withTransaction(pool,db => readOfficialParticipationReview(db,activity,'approved_binding',true));
	const file = async () => {
		const { data } = await http.json(optionsPath,200);
		const draftKey = randomUUID();
		const { data: filed } = await http.json('/requests',201,write({ type:'activity_score_appeal',activityId:activity,
			draftKey,contextToken:data.contextToken,description:'My ordinary base award is missing',uploadHandles:[await http.stage(draftKey)] }));
		const id = filed.original.requestId as string;
		const path = '/manager/appeals/'+id;
		const opening = await http.json(path+'/review-context?view=open',200,{},manager);
		const { data: opened } = await http.json(path+'/open',200,write({ open:true },opening.response.headers.get('etag')),manager);
		const evidenceId = opened.detail.revisions[0].evidence[0].evidenceId as string;
		return { id,evidenceId,context:() => http.json(path+'/review-context',200,{},manager),
			act:(code: number, init: RequestInit, actor = manager) => http.json(path+'/actions',code,init,actor) };
	};
	const approve = (decisionToken: string, evidenceId: string) => ({
		action:'approve',type:'activity_score_appeal',decisionToken,evidenceIds:[evidenceId],verificationBasis:'Verified the filed attendance evidence',
	});
	const confirm = async () => verify.confirm(manager,activity,'"' + (await proposal()).revision + '"',true);
	return { pool,http,verify,proposal,save,file,approve,confirm };
}

async function pausedWriters<T,U>(pool: Pool, table: 'TrainingScore'|'RequestNoticeCorrelation',
	winner: () => Promise<T>, contender: () => Promise<U>) {
	await pool.query(`CREATE FUNCTION pause_writer() RETURNS trigger LANGUAGE plpgsql AS
		$$BEGIN PERFORM pg_advisory_xact_lock(764026); RETURN NEW; END$$;
		CREATE TRIGGER pause_writer BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION pause_writer()`);
	const gate = await pool.connect();
	const waitFor = async (blockedBy: number) => {
		for (let i = 0; i < 150; i++) {
			const { rows:[row] } = await gate.query<{ pid:number }>(`SELECT pid FROM pg_stat_activity
				WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))`,[blockedBy]);
			if (row) return row.pid;
			await setTimeout(10);
		}
		throw new Error('Expected the paired writer to wait for the transaction lock');
	};
	let first: Promise<T> | undefined;
	let second: Promise<U> | undefined;
	try {
		const { rows:[session] } = await gate.query<{ pid:number }>('SELECT pg_backend_pid() AS pid, pg_advisory_lock(764026)');
		first = winner();
		void first.catch(() => {});
		const pid = await waitFor(session.pid);
		second = contender();
		void second.catch(() => {});
		await waitFor(pid);
	} finally {
		await gate.query('SELECT pg_advisory_unlock(764026)');
		gate.release();
		await pool.query(`DROP TRIGGER pause_writer ON "${table}"; DROP FUNCTION pause_writer()`);
	}
	return Promise.all([first!,second!]);
}

test('UC-26 first reuses historical Participation and UC-21 retains its independent claim', { skip:!requestsDatabaseUrl }, async t => {
	const { pool,http,verify,proposal,save,file,approve,confirm } = await fixture(t);
	await save(1,['1']);
	await save(2,[]);
	const reviewed = await proposal();
	// Controlled historical gap. A committed official publication predates the missing base award.
	await withTransaction(pool,async db => {
		const auditId = await writeAudit(db,{ actorUserId:manager,entityType:'ParticipationListVersion',entityId:activity,
			action:'participation.list.confirm',reason:'Historical fixture before credit was materialized' },true);
		const confirmedAt = new Date().toISOString();
		const sessions = (await attendanceSessionCards(db,activity)).map(card => ({
			sessionId:card.sessionId,startsAt:card.startsAt.toISOString(),endsAt:card.endsAt.toISOString(),
			location:card.location,registeredCount:card.registeredCount!,attendedCount:card.attendedCount!,
		}));
		await recordParticipationListVersion(db,{ activityId:activity,actor:manager,version:1,confirmedAt,
			completedAt:reviewed.completedAt!,evidenceKey:reviewed.revision,reviewToken:reviewed.revision,auditId,scoringSemesterId:'1',
			minimum:1,snapshot:{ schemaVersion:1,evidence:reviewed.evidence,participants:reviewed.participants,sessions,
				confirmation:{ evidenceKey:reviewed.revision,credits:[],correctedRegistrationIds:[],counts:{
					addedParticipants:1,removedParticipants:0,unchangedParticipants:0,awardedCredits:0,reactivatedCredits:0,
					excludedDependentCredits:0,retainedIndependentCredits:0,
				} } } });
	});
	const request = await file();
	const duplicate = await file();
	const missing = await request.context();
	assert.equal(missing.data.officialParticipationState,'missing_participation');
	assert.equal(missing.data.decisionToken,undefined);
	await request.act(412,write(approve('unavailable',request.evidenceId),missing.response.headers.get('etag')));
	assert.equal((await pool.query('SELECT FROM "Participation"')).rowCount,0);
	await pool.query(`INSERT INTO "Participation" (registration_id,verified_at,verified_by_user_id) VALUES (1,now(),$1)`,[manager]);
	await pool.query(`INSERT INTO "TrainingScore" (participation_id,policy_version_id,criterion_id,semester_id,
		base_points,weighted_points,points_awarded,awarded_by_user_id) VALUES (1,1,1,1,5,5,5,$1)`,[manager]);
	const conflict = await request.context();
	assert.equal(conflict.data.relatedSourceState,'integrity_conflict');
	assert.equal(conflict.data.decisionToken,undefined);
	await request.act(412,write(approve('unavailable',request.evidenceId),conflict.response.headers.get('etag')));
	await pool.query('DELETE FROM "TrainingScore" WHERE participation_id=1');
	await save(1,[],'replace');
	const official = await withTransaction(pool,db => readParticipationListVersion(db,activity));
	assert.equal(official?.version,1);
	assert.equal(official?.snapshot.participants.length,1);
	const context = await request.context();
	assert.equal(context.data.officialParticipationState,'eligible');
	assert.equal(context.data.relatedSourceState,'missing');
	const command = approve(context.data.decisionToken,request.evidenceId);
	const tag = context.response.headers.get('etag');
	await request.act(404,write({ ...command,evidenceIds:[duplicate.evidenceId] },tag));
	await request.act(412,write({ ...command,decisionToken:'a stale token' },tag));
	http.setScoringAuthority(false);
	assert.equal((await request.context()).data.decisionToken,undefined);
	await request.act(412,write(command,tag));
	http.setScoringAuthority(true);

	await pool.query(`CREATE FUNCTION reject_request_intent() RETURNS trigger LANGUAGE plpgsql AS
		$$BEGIN RAISE EXCEPTION 'fixture cannot enqueue approval'; END$$;
		CREATE TRIGGER reject_request_intent BEFORE INSERT ON "NotificationDelivery"
		FOR EACH ROW EXECUTE FUNCTION reject_request_intent()`);
	const exact = write(command,tag);
	const state = async () => (await pool.query(`SELECT
		(SELECT count(*)::int FROM "Participation") AS participation,
		(SELECT count(*)::int FROM "Appeal") AS appeals,
		(SELECT count(*)::int FROM "TrainingScore") AS scores,
		(SELECT count(*)::int FROM "ActivityScoreAwardClaim") AS claims,
		(SELECT count(*)::int FROM "TrainingScoreRuleLink") AS links,
		(SELECT count(*)::int FROM "ManagedRequestDecision") AS decisions,
		(SELECT count(*)::int FROM "AuditLog") AS audits,
		(SELECT count(*)::int FROM "RequestNoticeCorrelation") AS notices,
		(SELECT count(*)::int FROM "NotificationDelivery") AS delivery,
		(SELECT count(*)::int FROM "RequestReplayReceipt") AS receipts`)).rows[0];
	const before = await state();
	await request.act(500,exact);
	assert.deepEqual(await state(),before);
	assert.equal((await http.json('/requests/'+request.id,200)).data.request.status,'under_review');
	await pool.query('DROP TRIGGER reject_request_intent ON "NotificationDelivery"');

	const old = '"' + (await proposal()).revision + '"';
	const [approval] = await pausedWriters(pool,'RequestNoticeCorrelation',() => request.act(200,exact),() =>
		assert.rejects(verify.confirm(manager,activity,old,true),{ status:412 }));
	assert.equal(approval.data.current.status,'approved');
	assert.equal(approval.data.original.requestId,request.id);
	const after = await state();
	assert.deepEqual(after,{ participation:before.participation,appeals:1,scores:1,claims:1,links:1,decisions:1,
		audits:before.audits+1,notices:before.notices+1,delivery:before.delivery+1,receipts:before.receipts+1 });
	assert.deepEqual((await request.act(200,exact)).data.original,approval.data.original);
	assert.equal((await request.act(200,exact)).data.replayed,true);
	await request.act(409,write({ ...command,verificationBasis:'Different evidence basis' },tag,exact.headers['Idempotency-Key']));
	await request.act(404,exact,'f7-other');
	assert.deepEqual(await state(),after);

	const { rows:[stored] } = await pool.query(`SELECT c.origin,c.score_id::text AS score,c.appeal_id::text AS appeal,
		a.status,a.type,a.issue_type,a.registration_id AS "appealRegistration",a.score_id AS "appealScore",
		t.participation_id::text AS participation,t.recognition_id,t.points_awarded,m.rule_key,d.effect_ref,d.basis
		FROM "ActivityScoreAwardClaim" c JOIN "Appeal" a USING(appeal_id) JOIN "TrainingScore" t ON t.score_id=c.score_id
		JOIN "TrainingScoreRuleLink" m ON m.score_id=c.score_id JOIN "ManagedRequestDecision" d ON d.effect_ref='activity-base:'||c.score_id`);
	assert.deepEqual([stored.origin,stored.status,stored.type,stored.issue_type,stored.appealRegistration,stored.appealScore,
		stored.participation,stored.recognition_id,Number(stored.points_awarded),stored.rule_key],
		['internal_appeal','approved','score_correction','missing_score',null,null,'1',null,5,rule]);
	assert.equal(stored.basis.appealId,stored.appeal);
	assert.equal(stored.basis.officialVersion,1);
	assert.deepEqual((await http.json('/requests',200)).data.items.map((item: { requestId:string }) => item.requestId).sort(),
		[request.id,duplicate.id].sort());
	await http.json('/requests/'+stored.appeal,404);
	assert.equal((await confirm()).retainedIndependentCredits,1);
	await save(1,['1'],'replace');
	const requalified = await confirm();
	assert.equal(requalified.retainedIndependentCredits,1);
	assert.equal(requalified.awardedCredits,0);
	assert.deepEqual((await pool.query('SELECT score_id::text FROM "TrainingScore"')).rows,[{ score_id:stored.score }]);
});

test('UC-21 first wins the ordinary claim and UC-26 records only a verified Already reflected decision', { skip:!requestsDatabaseUrl }, async t => {
	const { pool,http,verify,proposal,save,file,approve } = await fixture(t);
	await save(1,[]);
	await save(2,[]);
	await verify.confirm(manager,activity,'"' + (await proposal()).revision + '"',true);
	const request = await file();
	const before = await request.context();
	assert.equal(before.data.officialParticipationState,'ineligible');
	assert.equal(before.data.decisionToken,undefined);
	await save(1,['1'],'replace');
	const old = '"' + (await proposal()).revision + '"';
	await pausedWriters(pool,'TrainingScore',() => verify.confirm(manager,activity,old,true),() =>
		request.act(412,write(approve('out-of-date',request.evidenceId),before.response.headers.get('etag'))));
	const fresh = await request.context();
	assert.equal(fresh.data.officialParticipationState,'eligible');
	assert.equal(fresh.data.officialResultVersion,'2');
	assert.equal(fresh.data.relatedSourceState,'recorded');
	const tag = fresh.response.headers.get('etag');
	await request.act(409,write(approve(fresh.data.decisionToken,request.evidenceId),tag));
	const command = { action:'reject',type:'activity_score_appeal',disposition:'already_reflected',reason:'Already reflected',
		verificationBasis:'Verified the same ordinary base award in the latest official result',decisionToken:fresh.data.decisionToken,
		evidenceIds:[request.evidenceId],relatedResultRef:fresh.data.relatedResultRef };
	await request.act(404,write({ ...command,relatedResultRef:'activity-base:9999' },tag));
	const exact = write(command,tag);
	assert.equal((await request.act(200,exact)).data.current.status,'rejected');
	assert.equal((await request.act(200,exact)).data.replayed,true);
	const detail = await http.json('/requests/'+request.id,200);
	assert.equal(detail.data.decision.disposition,'already_reflected');
	assert.equal(detail.data.decision.relatedResultRef,fresh.data.relatedResultRef);
	const { rows:[stored] } = await pool.query(`SELECT d.disposition,d.effect_ref,d.basis,c.origin,
		(SELECT count(*)::int FROM "TrainingScore") AS scores,(SELECT count(*)::int FROM "Appeal") AS appeals,
		(SELECT count(*)::int FROM "RequestNoticeCorrelation" WHERE notice_kind='already_reflected') AS notices
		FROM "ManagedRequestDecision" d CROSS JOIN "ActivityScoreAwardClaim" c`);
	assert.equal(stored.basis.officialVersion,2);
	assert.deepEqual([stored.disposition,stored.effect_ref,stored.origin,stored.scores,stored.appeals,stored.notices],
		['already_reflected',null,'participation',1,0,1]);
});
