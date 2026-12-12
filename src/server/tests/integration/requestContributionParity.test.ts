import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { OwnedTrainingPolicyScoreService } from '../../src/services/OwnedTrainingPolicyScore.ts';
import { readRequestScoringContext } from '../../src/services/RequestScoringContext.ts';
import { distinctEntitlementRevision, interpretationRevision, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { requestsDatabaseUrl, requestsFixture } from '../helpers/requestsPostgres.ts';
import { requestScoringFixture } from '../helpers/requestScoringFixture.ts';

const manager = 'f7-manager';
const student = 'f7-s1';
const activity = 'F7-ACT';
const baseRule = '1.3.2.participation';
const research = '1.3.1.participation';
const survey = '2.4.survey';
const seminar = '1.3.4.seminar';
const summaryPath = '/training-scores/me/policy-summary?semesterId=';
const contributionsPath = '/training-scores/me/policy-contributions?semesterId=';
const post = (body: object, etag?: string | null) => ({
	method:'POST',body:JSON.stringify(body),headers:{
		'Content-Type':'application/json','Idempotency-Key':randomUUID(),...(etag && { 'If-Match':etag }),
	},
});

test('T030 reads approved Requests and native scores once through the normal owned composition', { skip:!requestsDatabaseUrl }, async t => {
	const { pool,close } = await requestsFixture();
	t.after(close);
	const { http, writeNative, instant } = await requestScoringFixture(pool);
	t.after(http.close);
	const open = async (type:string, query:string, args:Record<string,unknown>) => {
		const { data: filing } = await http.json('/requests/filing-options?type='+type+query,200);
		const draftKey = randomUUID();
		const { data: receipt } = await http.json('/requests',201,post({ type,draftKey,contextToken:filing.contextToken,
			description:'Verified fixture submission',uploadHandles:[await http.stage(draftKey)],...args,
			...(filing.selectedRecord?.ref && { disputedResultRef:filing.selectedRecord.ref }),
		}));
		const id = receipt.original.requestId as string;
		const path = '/manager/appeals/'+id;
		const opening = await http.json(path+'/review-context?view=open',200,{},manager);
		const { data: opened } = await http.json(path+'/open',200,post({ open:true },opening.response.headers.get('etag')),manager);
		return { id,path,type,evidenceId:opened.detail.revisions[0].evidence[0].evidenceId as string };
	};
	const surveyRequest = (claim:string) => open('non_activity_score_appeal','&semesterId=1&policySubjectRef=verified-survey',
		{ semesterId:'1',policySubjectRef:'verified-survey',claim });
	const decide = async (request:Awaited<ReturnType<typeof open>>, fields:Record<string,unknown>) => {
		const context = await http.json(request.path+'/review-context',200,{},manager);
		assert(context.data.decisionToken);
		const { data } = await http.json(request.path+'/actions',200,post({ action:'approve',type:request.type,
			decisionToken:context.data.decisionToken,evidenceIds:[request.evidenceId],verificationBasis:'Verified supporting evidence',
			...(typeof fields.disposition === 'string' && { relatedResultRef:context.data.relatedResultRef }),...fields,
		},context.response.headers.get('etag')),manager);
		return data.current.status;
	};
	const change = (operation:'record_missing'|'correct', requestedPoints:number) => ({
		recordChange:{ operation,value:{ kind:'rule',rule:{ policyKey,ruleKey:survey },requestedPoints } },
	});
	const recognition = await open('external_recognition','&categoryCode=academic',{ categoryCode:'academic',subject:'External research programme' });
	const base = await open('activity_score_appeal','&activityId='+activity,{ activityId:activity });
	const duplicateBase = await open('activity_score_appeal','&activityId='+activity,{ activityId:activity });
	const missing = await surveyRequest('missing');
	const duplicate = await surveyRequest('missing');
	assert.equal(await decide(recognition,{ rule:{ policyKey,ruleKey:research },entitlementBasis:'One verified external entitlement',
		ruleSelectionBasis:'Verified the historical research rule',occurrenceVerification:{ occurredAt:instant,verificationBasis:'Issuer evidence' } }),'approved');
	assert.equal(await decide(base,{}),'approved');
	assert.equal(await decide(missing,change('record_missing',5)),'approved');
	const scores = async () => (await http.json(summaryPath+'1',200)).data;
	const details = async () => (await http.json(contributionsPath+'1',200)).data.items as {
		contributionId:string; ruleKey:string|null; source:string; rawPoints:string|null; effectivePoints:string|null; adjustmentPoints:string|null;
	}[];
	const initial = await details();
	assert.deepEqual(initial.filter(item => item.ruleKey).map(item => [item.ruleKey,item.source,item.effectivePoints]).sort(),
		[[research,'approved_recognition','5'],[baseRule,'approved_appeal','5'],[survey,'approved_appeal','5']].sort());
	for (const [request,ruleKey] of [[recognition,research],[base,baseRule],[missing,survey]] as const) {
		const { data } = await http.json('/requests/'+request.id,200);
		assert.equal(data.decision.outcome,'approved');
		assert.equal(data.decision.relatedResultRef,initial.find(item => item.ruleKey === ruleKey)?.contributionId);
		assert(!JSON.stringify(data.decision).includes('fixture verified occurrence'));
		await http.json('/requests/'+request.id,404,{},'f7-s2');
	}
	assert.equal((await scores()).total,15);
	assert.equal((await scores()).classification,'poor');
	assert.equal((await scores()).interpretationRevision,distinctEntitlementRevision);
	assert.equal((await http.json(summaryPath+'2',200)).data.interpretationRevision,interpretationRevision);
	assert.deepEqual((await http.json(contributionsPath+'1',200,{},'f7-s2')).data.items,[]);
	await http.json(summaryPath+'1',403,{},manager);
	await http.json(contributionsPath+'1&studentId=f7-s1',400,{},'f7-s2');

	await t.test('Already reflected, correction and revocation agree after reload',async () => {
		assert.equal(await decide(duplicateBase,{ action:'reject',disposition:'already_reflected',reason:'Verified existing base award' }),'rejected');
		assert.equal((await http.json('/requests/'+duplicateBase.id,200)).data.decision.disposition,'already_reflected');
		assert.equal(await decide(duplicate,{ action:'reject',disposition:'already_reflected',reason:'Already reflected',
			...change('record_missing',5) }),'rejected');
		assert.equal((await http.json('/requests/'+duplicate.id,200)).data.decision.disposition,'already_reflected');
		assert.deepEqual(await details(),initial);
		const correction = await surveyRequest('incorrect');
		assert.equal(await decide(correction,change('correct',8)),'approved');
		assert.equal((await scores()).total,18);
		const corrected = (await details()).filter(item => item.ruleKey === survey);
		assert.equal(corrected.length,1);
		assert.equal(corrected[0].effectivePoints,'8');
		assert.equal(corrected[0].contributionId,initial.find(item => item.ruleKey === survey)?.contributionId);
		assert.equal((await http.json('/requests/'+correction.id,200)).data.decision.relatedResultRef,corrected[0].contributionId);
		const revoke = await surveyRequest('revoke');
		assert.equal(await decide(revoke,{ recordChange:{ operation:'revoke' } }),'approved');
		assert.equal((await scores()).total,10);
		assert.equal((await details()).filter(item => item.ruleKey === survey).length,0);
		const revoked = (await http.json('/requests/'+revoke.id,200)).data.decision;
		assert.equal(revoked.outcome,'approved');
		assert.equal(revoked.relatedResultRef,corrected[0].contributionId);
	});

	await t.test('distinct policy entitlements survive an external and native occurrence alias',async () => {
		const identity = { studentId:student,group:'1.3.2.contestant',occurrenceRef:'verified:external-research',rowId:'1',inputRows:[1] };
		await writeNative([{ ...identity,expectedRevision:0,operation:'confirm',entry:{ kind:'rule',ruleKey:'1.3.2.first' } }]);
		const distinct = await scores();
		assert.equal(distinct.status,'available');
		assert.equal(distinct.total,20);
		const differentEntitlements = (await details()).filter(item => [research,'1.3.2.first'].includes(item.ruleKey ?? ''));
		assert.equal(differentEntitlements.length,2);
		assert.notEqual(differentEntitlements[0].contributionId,differentEntitlements[1].contributionId);
		await writeNative([{ ...identity,expectedRevision:1,operation:'revoke',reason:'Finished scoring comparison fixture' }]);
		assert.equal((await scores()).total,10);
	});

	await t.test('same-snapshot provenance, compatible adjustments and Function 7 limits',async () => {
		const compatibleAdjustment = async () => withTransaction(pool, async db => {
			await db.query(`UPDATE "TrainingScore" SET points_awarded=6;
				WITH changed AS (
					INSERT INTO "ScoreChange"(score_id,old_points,new_points,changed_by_user_id,reason)
					SELECT score_id,5,6,'f7-manager','Compatible fixture adjustment' FROM "TrainingScore" RETURNING score_id,change_id
				) INSERT INTO "ScoreAdjustment"(score_id,change_id,delta,approved_by_user_id,reason)
					SELECT score_id,change_id,1,'f7-manager','Approved fixture adjustment' FROM changed`);
		});
		const sameSnapshot = new OwnedTrainingPolicyScoreService(pool,async (db,owner,term,native) => {
			assert.equal((await db.query('SHOW transaction_isolation')).rows[0].transaction_isolation,'repeatable read');
			assert.equal((await db.query('SHOW transaction_read_only')).rows[0].transaction_read_only,'on');
			await compatibleAdjustment();
			assert.deepEqual((await db.query('SELECT points_awarded::text AS points FROM "TrainingScore" ORDER BY score_id')).rows,
				[{ points:'5.00' },{ points:'5.00' }]);
			return readRequestScoringContext(db,owner,term,native);
		});
		assert.equal((await sameSnapshot.read(student,'1')).summary.total,10);
		assert.equal((await scores()).total,12);
		assert.deepEqual((await details()).filter(item => item.ruleKey).map(item => [item.effectivePoints,item.adjustmentPoints]),
			[['6','1'],['6','1']]);
		await writeNative([1,2,3].map(index => ({
			studentId:student,group:seminar,occurrenceRef:'verified-seminar-'+index,rowId:String(index),inputRows:[index],expectedRevision:0,
			operation:'confirm',entry:{ kind:'rule',ruleKey:seminar },
		})));
		const capped = await scores();
		assert.equal(capped.total,20);
		assert(capped.categories[0].reasonCodes.includes('category_limit'));
		assert(capped.categories[0].sections.flatMap((section:{ rules:{ruleKey:string;effectivePoints:string;reasonCodes:string[]}[] }) => section.rules)
			.some((rule:{ ruleKey:string;effectivePoints:string;reasonCodes:string[] }) =>
				rule.ruleKey === seminar && rule.effectivePoints === '10' && rule.reasonCodes.includes('rule_limit')));
		await pool.query('UPDATE "TrainingScore" SET points_awarded=7 WHERE recognition_id IS NOT NULL');
		const held = await scores();
		assert.equal(held.total,null);
		assert.equal(held.status,'integrity_exception');
		assert(held.reasonCodes.includes('effective_amount_requires_review'));
		assert(!(await details()).some(item => item.ruleKey === research));
		await pool.query('UPDATE "TrainingScore" SET points_awarded=6 WHERE recognition_id IS NOT NULL');
	});

	await t.test('missing scope and mismatched decision provenance fail closed',async () => {
		const role = 'request_read_'+randomUUID().replaceAll('-','');
		await pool.query('CREATE ROLE '+role+' NOLOGIN');
		try {
			const source = await withTransaction(pool,async db => {
				await db.query('SET LOCAL ROLE '+role);
				return readRequestScoringContext(db,student,'1',{ binding:{ kind:'unavailable',reason:'missing' },
					awards:[],mappedActivityAwards:[],evidence:[] });
			});
			assert.deepEqual(source,{ effects:[],findings:[{ status:'unavailable',reason:'request_scoring_context_unavailable' }] });
		} finally {
			await pool.query('DROP ROLE '+role);
		}
		await pool.query(`UPDATE "Appeal" SET reviewed_by_user_id='f7-other' WHERE type='score_correction' AND issue_type='missing_score'`);
		const held = await scores();
		assert.equal(held.status,'integrity_exception');
		assert.equal(held.total,null);
		assert(held.reasonCodes.includes('invalid_request_effect'));
		assert(!(await details()).some(item => item.ruleKey === baseRule));
	});
});
