import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import pg from 'pg';
import { databaseUrl,disposableFunction7Database } from '../helpers/function7Postgres.ts';
import { seedConfirmationFixture } from '../helpers/function7C2bFixture.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { pdfSquashed } from '../helpers/pdfText.ts';
import { ParticipationVerificationService } from '../../src/services/ParticipationVerificationService.ts';
import { controlledTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import { TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import { OwnedTrainingPolicyScoreService } from '../../src/services/OwnedTrainingPolicyScore.ts';
import { distinctEntitlementRevision,policyKey,type PolicyInterpretation } from '../../src/services/TrainingPolicyInterpretation.ts';
import { validateTrainingPolicyEntry } from '../../src/services/TrainingPolicyEvaluator.ts';
import { activityAwardRule } from '../../src/services/ActivityAwardEligibility.ts';

const read = (path:string) => readFileSync(new URL('../../../'+path,import.meta.url),'utf8');
const root='/manager/training-score-evidence';
const activity='/manager/attendance-result/activities/F7-ACT';
const scope={ kind:'additional_award',activityId:'F7-ACT' };
const query='?kind=additional_award&activityId=F7-ACT';

for (const research of [false,true]) {
	test(research ? 'H04 real research base and independent research prize' : 'H05–H10 H12 H14 H17 U10 and O01–O04 real Additional Awards',
		{ skip:!databaseUrl },async t=>{
		const url=new URL(databaseUrl!);
		assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
		url.pathname='/postgres';
		const admin=new pg.Client({ connectionString:url.href });
		await admin.connect();
		const name='function7_test_h2_'+randomUUID().replaceAll('-','');
		await admin.query('CREATE DATABASE '+name);
		url.pathname='/'+name;
		let db:Awaited<ReturnType<typeof disposableFunction7Database>>|undefined;
		let http:Awaited<ReturnType<typeof function7Http>>|undefined;
		t.after(async()=>{
			try {
				await http?.close();
				await db?.close();
				await admin.query('DROP DATABASE '+name);
			} finally { await admin.end(); }
		});
		db=await disposableFunction7Database(url.href,true,true,true);
		const {pool}=db;
		await seedConfirmationFixture(pool);
		for (const migration of ['019_function7_training_policy','020_function7_semester_training_policy',
			'021_function7_training_evidence','022_function7_activity_policy_binding']) {
			await pool.query(read('db/migrations/'+migration+'.sql'));
		}
		const base=research?'1.3.1.participation':'1.3.2.participation';
		await pool.query(`
			INSERT INTO "SemesterTrainingPolicy" VALUES
				(1,'${policyKey}','${distinctEntitlementRevision}','f7-manager','fixture','fixture','2026-04-01','2026-05-01');
			UPDATE "ActivityScore" SET base_points=5 WHERE activity_id='F7-ACT';
			INSERT INTO "ActivityTrainingPolicy" VALUES
				('F7-ACT',1,'${policyKey}','${distinctEntitlementRevision}','required_numeric_base','${base}',1,1,
				 'f7-manager','fixture','fixture','2026-06-01','2026-07-01');
			INSERT INTO "User" (user_id,email,password_hash,full_name) VALUES ('f7-organizer','h2@example.invalid','test','Unregistered organizer');
			INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('f7-organizer','F7',2024);
			INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id) VALUES ('f7-organizer',42,'f7-manager');
			INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
			SELECT u.user_id,p.permission_id,'f7-manager' FROM "User" u CROSS JOIN "Permission" p
			WHERE u.user_id IN ('f7-s1','f7-organizer') AND p.code='score.read_own' ON CONFLICT DO NOTHING;
			INSERT INTO "TrainingAssessmentContext" (student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id)
				SELECT user_id,1,'none',false,false,false,'fixture','f7-manager' FROM "Student" WHERE user_id IN ('f7-s1','f7-organizer');
		`);
		let failPayload = false;
		const service = new TrainingEvidenceReviewService(pool,{
			faculty:controlledTrainingEvidenceFaculty(() => ({ assigned:true,revision:'isolated-h2-faculty',currentSemesterId:'1',
				historicalFaculty:new Map() })),
			insertRuleEvidence:async (connection,input)=>{
				if (failPayload && input.ruleKey === '4.2.organizer') throw new Error('Forced award payload failure');
				const {rows:[payload]}=await connection.query(`INSERT INTO "TrainingPolicyEvidence"
					(student_user_id,semester_id,activity_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
					VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'verified',$9,now()) RETURNING evidence_id::text AS id`,
				[input.studentId,input.scope.semesterId,input.scope.kind==='activity'?input.scope.activityId:null,input.policyKey,
					input.ruleKey,input.occurrenceKey,input.submissionRef,input.points,input.actor]);
				return payload.id;
			},
		});
		const owned=new OwnedTrainingPolicyScoreService(pool,async()=>({ effects:[],orientation:'not_applicable' }));
		http=await function7Http(pool,undefined,undefined,new ParticipationVerificationService(pool,'approved_binding'),service,owned);
		const call=http.call;
		const readOwned=(actor='f7-s1')=>call('GET','/training-scores/me/policy-summary?semesterId=1',200,{actor}).then(r=>r.body.data);
		const detail=(actor='f7-s1')=>call('GET','/training-scores/me/policy-contributions?semesterId=1',200,{actor}).then(r=>r.body.data);
		const save = async (session:number,ids:string[],operation:'create'|'replace')=>{
			const draft=await call('POST',activity+'/sessions/'+session+'/previews',201,{ data:{operation,registrationIds:ids} });
			await call('POST','/manager/attendance-result/previews/'+draft.body.data.previewId+'/confirm',200,{
				etag:draft.etag,data:{confirmed:true,acknowledgeDestructive:true,reason:'H2 attendance fixture'},
			});
		};
		const publish=async()=>{
			const review=await call('GET',activity+'/proposal',200);
			assert.equal(review.body.data.canConfirm,true);
			return call('POST',activity+'/versions',200,{ etag:review.etag,data:{confirmed:true} });
		};
		await call('GET',root+'/options'+query,409);
		await save(1,['1'],'create');
		await save(2,['1'],'create');
		await publish();
		await call('GET',root+'/options'+query,404,{actor:'f7-other'});
		const groups=(await call('GET',root+'/options'+query,200)).body.data.groups as { groupKey:string;rules:{ruleKey:string}[] }[];
		const row=(ruleKey:string,studentNumber='f7-s1')=>({
			studentNumber,groupKey:groups.find(group=>group.rules.some(rule=>rule.ruleKey===ruleKey))!.groupKey,
			action:'record',value:{kind:'rule',ruleKey},reason:'Manager verified this eligibility in the H2 fixture',
		});
		const preview=(rows:unknown[])=>call('POST',root+'/previews',201,{data:{scope,rows}});
		const confirm=(draft:Awaited<ReturnType<typeof preview>>,key=randomUUID(),ids=['1'])=>service.confirm(
			'f7-manager',draft.body.data.previewId,draft.body.data.revision,key,ids,true);
		const revise=(record:{recordId:string;revision:number},ruleKey:string,revoke=false)=>({
			...row(ruleKey),action:revoke?'revoke':'correct',recordId:record.recordId,expectedRevision:record.revision,
			...(revoke && { value:undefined }),
		});
		const states=async()=>(await pool.query(`SELECT ARRAY(SELECT to_jsonb(t) FROM "TrainingScore" t ORDER BY score_id) AS scores,
			ARRAY(SELECT to_jsonb(v) FROM "ParticipationListVersion" v ORDER BY version) AS versions,
			ARRAY(SELECT to_jsonb(e) FROM "TrainingEvidenceEvent" e ORDER BY audit_id) AS awards,
			ARRAY(SELECT to_jsonb(a) FROM "AuditLog" a ORDER BY audit_id) AS audit`)).rows[0];
		assert.equal((await readOwned()).total,5);
		if (research) {
			await confirm(await preview([row('1.3.1.first')]));
			assert.equal((await readOwned()).total,15);
			assert.deepEqual((await detail()).items.map((item:{source:string})=>item.source).sort(),['additional_award','base_award']);
			return;
		}
		const initial=await states();
		const exportPath=activity+'/export?language=en';
		const pdf=pdfSquashed((await http.pdf(exportPath)).bytes);
		const drafts=await Promise.all([preview([row('1.3.2.second')]),preview([row('1.3.2.first')])]);
		const defaultService = new TrainingEvidenceReviewService(pool);
		await assert.rejects(defaultService.confirm('f7-manager',drafts[0].body.data.previewId,
			drafts[0].body.data.revision,randomUUID(),['1'],true),/approved evidence write boundary is unavailable/);
		const outcomes=await Promise.allSettled(drafts.map(draft=>confirm(draft)));
		assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,1);
		const current=outcomes.find(result=>result.status==='fulfilled')!.value.items[0].record;
		const second = current.value?.kind==='rule' && current.value.ruleKey==='1.3.2.second'
			? current : (await confirm(await preview([revise(current,'1.3.2.second')]))).items[0].record;
		assert.equal((await readOwned()).total,9);
		const firstDraft=await preview([revise(second,'1.3.2.first')]);
		const key=randomUUID();
		const path=root+'/previews/'+firstDraft.body.data.previewId+'/confirm';
		const body={confirmedRowIds:['1'],acknowledgeCorrectionsAndRevocations:true};
		const response=await function7HttpConfirm(call,path,firstDraft.etag!,key,body);
		assert.deepEqual(await function7HttpConfirm(call,path,firstDraft.etag!,key,body),response);
		const first=response.items[0].record;
		assert.equal(first.recordId,second.recordId);
		assert.equal(first.revision,second.revision+1);
		assert.equal((await readOwned()).total,10);
		assert.deepEqual((await detail()).items.map((item:{source:string;state:string})=>[item.source,item.state]).sort(),
			[['additional_award','included'],['base_award','excluded']]);
		const revoked=(await confirm(await preview([revise(first,'1.3.2.first',true)]))).items[0].record;
		assert.equal((await readOwned()).total,5);
		assert.deepEqual((await states()).scores,initial.scores);
		assert.deepEqual((await states()).versions,initial.versions);
		assert.equal(pdfSquashed((await http.pdf(exportPath)).bytes),pdf);

		assert.equal((await preview([{ ...row('1.3.2.organizer','f7-organizer'),reason:undefined }])).body.data.items[0].disposition,'invalid');
		assert.equal((await preview([row('1.3.2.organizer','unknown-student')])).body.data.items[0].disposition,'invalid');
		const multipart=new FormData();
		multipart.set('kind','additional_award');multipart.set('activityId','F7-ACT');
		multipart.set('file',new Blob(['studentNumber,groupKey,action,kind,ruleKey,reason\nf7-organizer,1.3.2.organizing-role,record,rule,1.3.2.organizer,Verified organizer']),
			'awards.csv');
		await confirm(await call('POST',root+'/previews',201,{data:multipart}));
		assert.equal((await readOwned('f7-organizer')).total,10);
		assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "Registration" WHERE user_id='f7-organizer'`)).rows[0].n,0);

		assert.equal((await preview([row('2.2.award')])).body.data.items[0].disposition,'invalid');
		await confirm(await preview([row('2.2.promotion'),row('2.2.award')]),randomUUID(),['1','2']);
		assert.equal((await readOwned()).total,15);
		await confirm(await preview([row('4.3.community'),row('4.3.recognition')]),randomUUID(),['1','2']);
		assert.equal((await readOwned()).total,25);
		const rollback=await preview([row('4.2.volunteer'),row('4.2.organizer')]);
		const beforeFailure=await states();
		failPayload=true;
		await assert.rejects(confirm(rollback,randomUUID(),['1','2']),/Forced award payload failure/);
		assert.deepEqual(await states(),beforeFailure);
		failPayload=false;
		await confirm(rollback,randomUUID(),['1','2']);
		assert.equal((await readOwned()).total,32);

		const dependent=await confirm(await preview([row('3.1.participation')]));
		assert.equal((await readOwned()).total,35);
		await save(2,[],'replace');
		assert.equal((await readOwned()).total,35);
		assert.equal(pdfSquashed((await http.pdf(exportPath)).bytes),pdf);
		await publish();
		assert.equal((await readOwned()).total,32);
		assert.equal((await readOwned('f7-organizer')).total,10);
		const denied=await preview([revise(dependent.items[0].record,'3.1.participation')]);
		assert.equal(denied.body.data.items[0].disposition,'invalid');
		const audit=(await states()).audit.findLast((item:{action:string})=>item.action==='participation.list.confirm');
		assert.deepEqual(audit.after_values.awardEligibilityChanges,[{
			recordId:dependent.items[0].record.recordId,revision:1,before:true,after:false,
		}]);

		// An independently approved prize and organizing role remain valid if the base attendance is removed.
		const renewed = (await confirm(await preview([revise(revoked,'1.3.2.first')]))).items[0].record;
		await confirm(await preview([row('1.3.2.collaborator')]));
		assert.equal((await readOwned()).total,42);
		await save(1,[],'replace');
		await publish();
		assert.equal((await readOwned()).total,42);
		await confirm(await preview([revise(renewed,'1.3.2.first',true)]));
		assert.equal((await readOwned()).total,32);
		await save(1,['1'],'replace');
		await publish();
		assert.equal((await readOwned()).total,37);
		assert.deepEqual((await states()).scores,initial.scores);

		// A faculty writer and base writer compete for the same student and occurrence.
		const equivalent=await service.create('f7-manager',{kind:'faculty',facultyId:'F7',semesterId:'1'},[{
			studentNumber:'f7-s2',groupKey:'1.3.2.contestant',occurrenceRef:'F7-ACT',action:'record',
			value:{kind:'rule',ruleKey:'1.3.2.participation'},
		}]);
		assert.equal(equivalent.items[0].disposition,'ready');
		await save(1,['1','2'],'replace');
		const review = await call('GET',activity+'/proposal',200);
		const baseWriter=new ParticipationVerificationService(pool,'approved_binding');
		const race=await Promise.allSettled([
			baseWriter.confirm('f7-manager','F7-ACT',review.etag,true),
			service.confirm('f7-manager',equivalent.previewId,equivalent.revision,randomUUID(),['1'],true),
		]);
		assert.equal(race.filter(outcome=>outcome.status==='fulfilled').length,1);
		const {rows:[credits]}=await pool.query(`SELECT
			(SELECT count(*)::int FROM "ActivityScoreAwardClaim" WHERE student_id='f7-s2' AND activity_id='F7-ACT') AS base,
			(SELECT count(*)::int FROM "TrainingEvidenceState" WHERE student_user_id='f7-s2' AND occurrence_ref='F7-ACT') AS evidence`);
		assert.equal(credits.base+credits.evidence,1);
	});
}

async function function7HttpConfirm(call:Awaited<ReturnType<typeof function7Http>>['call'],path:string,etag:string,key:string,body:unknown) {
	return (await call('POST',path,200,{ etag,headers:{'Idempotency-Key':key},data:body })).body.data;
}

test('H18 controlled activity-specific up-to rule accepts 10 and rejects 11 or 9.5',()=>{
	const rule={ key:'fixture.up-to',group:'fixture',section:'4.2',category:4,scope:'occurrence' as const,
		points:null,maxPoints:10,applicability:'Controlled H18 award',requiresSessions:false };
	const policy:PolicyInterpretation={ policyKey,revision:distinctEntitlementRevision,rules:new Map([[rule.key,rule]]),
		categories:new Map(),assessments:new Map() };
	assert(activityAwardRule(rule));
	for (const [points,expected] of [[10,'accepted'],[11,'invalid'],[9.5,'invalid']] as const) {
		const validated = validateTrainingPolicyEntry(policy,{kind:'rule',ruleKey:rule.key,points});
		assert.equal(validated.kind,expected);
		if (validated.kind === 'accepted') assert.equal(validated.points,10);
	}
});
