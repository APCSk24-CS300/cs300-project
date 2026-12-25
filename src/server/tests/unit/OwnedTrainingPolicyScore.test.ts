import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trainingPolicySeed } from '../helpers/trainingPolicySeed.ts';
import { evaluateTrainingPolicy, type EffectivePolicyInput } from '../../src/services/TrainingPolicyEvaluator.ts';
import { evaluateOwnedTrainingPolicy } from '../../src/services/OwnedTrainingPolicyScore.ts';
import { loadTrainingPolicy, policyKey, interpretationRevision, distinctEntitlementRevision } from '../../src/services/TrainingPolicyInterpretation.ts';
import type { ApprovedPolicyEffect, LegacyAward, OwnedTrainingPolicySnapshot } from '../../src/repositories/OwnedTrainingPolicyScoreRepository.ts';

const revision=distinctEntitlementRevision;
const metadata=trainingPolicySeed();
const policy=loadTrainingPolicy(policyKey,revision,metadata)!;
const oldPolicy=loadTrainingPolicy(policyKey,interpretationRevision,metadata)!;
const context={ discipline:'none',disability:false,suspended:false,expelled:false } as const;
function entry(id:string, ruleKey:string, entitlementRef?:string):EffectivePolicyInput {
	return { id,studentId:'S',semesterId:'1',entry:{ kind:'rule',ruleKey },state:'confirmed',
		provenance:'verified',eligibility:'verified',occurrenceRef:'event',requiredSessionsMet:true,entitlementRef };
}

test('O01–O03 approved groups are additive only in the new interpretation',()=>{
	for (const [first,second,total] of [
		['4.2.volunteer','4.2.organizer',7],['4.3.community','4.3.recognition',10],
		['1.3.2.participation','1.3.2.organizer',15],['3.1.participation','3.1.organizer',8],
	] as const) {
		const input={ studentId:'S',semesterId:'1',orientation:'not_applicable' as const,classification:context,
			contributions:[entry('first',first),entry('second',second)] };
		assert.equal(evaluateTrainingPolicy({ ...input,policy }).total,total);
		assert.equal(evaluateTrainingPolicy({ ...input,policy:oldPolicy }).status,'integrity_exception');
	}
	for (const section of ['1.3.2','3.1']) {
		assert.equal(policy.rules.get(section+'.organizer')?.group,policy.rules.get(section+'.collaborator')?.group);
		assert.notEqual(policy.rules.get(section+'.organizer')?.group,policy.rules.get(section+'.participation')?.group);
		const first=entry('organizer',section+'.organizer','role');
		const corrected={ ...entry('collaborator',section+'.collaborator','role'),replacesId:first.id };
		const input={ policy,studentId:'S',semesterId:'1',orientation:'not_applicable' as const,contributions:[first,corrected] };
		assert.equal(evaluateTrainingPolicy(input).total,section==='1.3.2'?5:3);
		assert.equal(evaluateTrainingPolicy({ ...input,contributions:[first,{ ...corrected,replacesId:undefined }] }).status,'integrity_exception');
	}
});

test('O04 compares trusted entitlements and never picks the highest award',()=>{
	const run=(refs:[string|undefined,string|undefined])=>evaluateTrainingPolicy({
		policy,studentId:'S',semesterId:'1',orientation:'not_applicable',
		contributions:[entry('local','4.2.organizer',refs[0]),entry('external','4.4.community',refs[1])],
	});
	assert.equal(run(['same','same']).status,'integrity_exception');
	assert.equal(run([undefined,undefined]).status,'integrity_exception');
	assert.equal(run(['roles','community']).total,7);
});

const award:LegacyAward={ id:'db-1',semesterId:'1',targetSemesterId:'1',activityId:'event',recognitionId:null,
	participationActive:true,claimState:null,claimOrigin:null,claimScoreId:null,rawPoints:'5.00',awardedPoints:'6.00',changeCount:1,
	adjustments:[{ id:'adjustment',delta:'1.00',old:'5.00',next:'6.00' }] };
const approval:ApprovedPolicyEffect={ sourceId:'score-db-1',entitlementRef:'event-participant',approvalRef:'fixture:approval',
	policyKey,interpretationRevision:revision,kind:'base_award',input:entry('base','1.3.2.participation'),
	rawPoints:'5',effectivePoints:'6',adjustments:[{id:'adjustment',delta:'1'}],legacyScoreId:award.id };
function snapshot(overrides:Partial<OwnedTrainingPolicySnapshot>={}):OwnedTrainingPolicySnapshot {
	return { binding:{ kind:'resolved',policy,binding:{ semesterId:'1',policyKey,interpretationRevision:revision,
		approvedBy:'owner',approvalRef:'fixture',publicationRef:'fixture',approvedAt:'2025-01-01',publishedAt:'2025-01-01' } },
		evidence:[],links:new Map(),awards:[award],context,approved:{ effects:[approval],orientation:'not_applicable' },unavailable:[],...overrides };
}

test('R6B proof-only ledger events are invisible to numeric contribution readers', () => {
	const baseline = evaluateOwnedTrainingPolicy('S','1',snapshot());
	const proof = {
		version:1 as const, ruleKey:'fixture.base', packageDigest:'a'.repeat(64), lane:'base_activity' as const,
		studentId:'S', semesterId:'1', populationRef:'standard-full-time', activityId:'event',
		unit:{ kind:'occurrence' as const,occurrenceKind:'activity' as const,occurrenceRef:'event' },
		source:{ kind:'manager_review' as const, evidenceId:'fixture-source',revision:'1' }, facts:{}, eligible:true,
		review:{ id:'proof-review',revision:1,reviewer:'fixture-manager',authority:'manager_review' as const },
	};
	const evidence: OwnedTrainingPolicySnapshot['evidence'] = [{
		recordId:'fact',studentId:'S',semesterId:'1',activityId:'event',recordedOn:'2026-01-01',
		group:'base',occurrenceRef:'event',policyKey,interpretationRevision:revision,revision:1,status:'confirmed',
		ruleKey:null,points:null,evidenceId:null,entry:{kind:'fact_attestation',policyProof:proof,outcome:'unavailable'},
	}];
	assert.deepEqual(evaluateOwnedTrainingPolicy('S','1',snapshot({ evidence })),baseline);
});

test('U03/U04/U08 only verified materialized adjustments contribute, exactly once',()=>{
	const confirmed=evaluateOwnedTrainingPolicy('S','1',snapshot());
	assert.equal(confirmed.summary.total,6);
	assert.deepEqual(confirmed.items.map(item=>[item.rawPoints,item.effectivePoints,item.adjustmentPoints]),[['5','6','1']]);
	for (const result of [
		snapshot({ awards:[{ ...award,awardedPoints:'5.00' }] }),
		snapshot({ approved:{ effects:[] } }),
		snapshot({ approved:{ effects:[{ ...approval,adjustments:[...approval.adjustments,...approval.adjustments] }] } }),
	]) {
		const unresolved=evaluateOwnedTrainingPolicy('S','1',result);
		assert.equal(unresolved.summary.total,null);
		assert.equal(unresolved.summary.status,'integrity_exception');
	}
	const unmapped=evaluateOwnedTrainingPolicy('S','1',snapshot({ awards:[{ ...award,adjustments:[],changeCount:0 }],approved:{ effects:[] } }));
	assert.equal(unmapped.summary.status,'unavailable');
	assert.equal(unmapped.summary.total,null);
});

test('historical evidence retains its verified subtotal when a required assessment is missing',()=>{
	const base = snapshot();
	const { summary, items } = evaluateOwnedTrainingPolicy('S','1', {
		...base, approved:{ ...base.approved,requiredGroups:['gpa'] },
	});
	assert.deepEqual([summary.status,summary.total,summary.provisionalTotal,summary.classification],['incomplete',null,6,null]);
	assert.deepEqual(items.map(item => [item.rawPoints,item.adjustmentPoints]),[['5','1']]);
});

test('U05 mapped evidence aliases do not become a second contribution',()=>{
	const sourceId='2', raw='5';
	const row={ recordId:'record',studentId:'S',semesterId:'1',activityId:null,
		policyKey,interpretationRevision:revision,group:'1.3.2.contestant',occurrenceRef:'event',ruleKey:'1.3.2.participation',
		revision:1,status:'confirmed' as const,entry:{kind:'rule' as const,ruleKey:'1.3.2.participation'},points:5,evidenceId:sourceId };
	const link={ id:sourceId,studentId:'S',semesterId:'1',activityId:null,
		policyKey,ruleKey:'1.3.2.participation',points:raw,occurrenceKey:'function7:record:1',ref:'function7-review:local:rows:1',reviewId:'local',eventActor:'owner',
		status:'verified',actor:'owner' };
	const result=evaluateOwnedTrainingPolicy('S','1',snapshot({ evidence:[row],links:new Map([[sourceId,link]]),
		approved:{ effects:[{ ...approval,linkedEvidenceId:sourceId }],orientation:'not_applicable' } }));
	assert.equal(result.summary.total,6);
	assert.equal(result.items.length,1);
});

test('U07 cross-term conflicts are detected before the selected-semester read',()=>{
	const other={ ...award,id:'db-2',semesterId:'2',targetSemesterId:'2' };
	const result=evaluateOwnedTrainingPolicy('S','1',snapshot({ awards:[award,other] }));
	assert.equal(result.summary.status,'integrity_exception');
	assert.equal(result.summary.total,null);
	assert(result.summary.reasonCodes.includes('conflicting_entitlement'));
	const recognized={ ...approval,sourceId:'recognized',legacyScoreId:undefined,kind:'approved_recognition' as const,
		input:{ ...approval.input,semesterId:'2' } };
	assert.equal(evaluateOwnedTrainingPolicy('S','1',snapshot({
		approved:{ effects:[approval,recognized],orientation:'not_applicable' },
	})).summary.status,'integrity_exception');
});

test('approved Recognition can supply a verified external entitlement with one legacy score alias',()=>{
	const recognition: LegacyAward = { ...award,activityId:null,recognitionId:'external',participationActive:false,
		awardedPoints:'5.00',changeCount:0,adjustments:[] };
	const effect: ApprovedPolicyEffect = { ...approval,kind:'approved_recognition',effectivePoints:'5',adjustments:[] };
	const read = (awards: LegacyAward[]) => evaluateOwnedTrainingPolicy('S','1',
		snapshot({ awards,approved:{ effects:[effect],orientation:'not_applicable' } }));
	const result = read([recognition]);
	assert.equal(result.summary.total,5);
	assert.deepEqual(result.items.map(item=>item.source),['approved_recognition']);
	assert.equal(read([{ ...recognition,activityId:'event' }]).summary.status,'integrity_exception');
});


test('O04 treats one violation as one entitlement without reinterpreting an older semester',()=>{
	const inputs=[entry('reprimand','2.1.reprimand'),entry('warning','2.1.warning')];
	const request={studentId:'S',semesterId:'1',orientation:'not_applicable' as const,classification:context,contributions:inputs};
	assert.equal(evaluateTrainingPolicy({...request,policy:oldPolicy}).categories[1].raw,'-20');
	assert.equal(evaluateTrainingPolicy({...request,policy}).status,'integrity_exception');
	assert.equal(evaluateTrainingPolicy({...request,policy,
		contributions:[inputs[0],{...inputs[1],occurrenceRef:'other-violation'}]}).categories[1].raw,'-20');
});

test('O04 detects local occurrence collisions even when the recorded rule group changed across semesters',()=>{
	const base={
		recordId:'one',studentId:'S',semesterId:'1',activityId:null,policyKey,interpretationRevision:revision,
		group:'4.2.volunteer',occurrenceRef:'same-event',ruleKey:'4.2.volunteer',revision:1,status:'confirmed' as const,
		entry:{kind:'rule' as const,ruleKey:'4.2.volunteer'},points:5,evidenceId:'1',
	};
	const result=evaluateOwnedTrainingPolicy('S','1',snapshot({ awards:[],approved:{ effects:[],orientation:'not_applicable' },
		evidence:[base,{ ...base,recordId:'two',semesterId:'2',group:'4.4.community',ruleKey:'4.4.community',
			entry:{kind:'rule',ruleKey:'4.4.community'},evidenceId:'2' }],
	}));
	assert.equal(result.summary.total,null);
	assert.equal(result.summary.status,'integrity_exception');
	assert(result.summary.reasonCodes.includes('conflicting_entitlement'));
});

test('confirmed zero, missing records, unknown, unavailable, integrity and classification states remain distinct',()=>{
	const base=snapshot({awards:[],approved:{effects:[],orientation:'not_applicable'}});
	const gpa={
		recordId:'gpa',studentId:'S',semesterId:'1',activityId:null,policyKey,interpretationRevision:revision,
		group:'gpa',occurrenceRef:null,ruleKey:null,revision:1,status:'confirmed' as const,
		entry:{kind:'points' as const,group:'gpa',points:0},points:0,evidenceId:null,
	};
	const run=(overrides:Partial<OwnedTrainingPolicySnapshot>={})=>evaluateOwnedTrainingPolicy('S','1',{...base,...overrides});
	const zero=run({evidence:[gpa]});
	assert.deepEqual([zero.summary.status,zero.summary.total,zero.items[0].state],['available',0,'confirmed_zero']);
	const missing=run();
	assert.deepEqual([missing.summary.status,missing.summary.total,missing.items.length],['no_records',null,0]);
	const unknown=run({evidence:[{...gpa,status:'unknown',entry:{kind:'unknown',group:'gpa'},points:null}]});
	assert.deepEqual([unknown.summary.status,unknown.summary.total,unknown.items[0].state],['incomplete',null,'unknown']);
	assert.equal(run({binding:{kind:'unavailable',reason:'missing'}}).summary.status,'unavailable');
	assert.equal(run({awards:[award]}).summary.status,'integrity_exception');
	const unassessed=run({evidence:[gpa],context:{...context,suspended:true}});
	assert.deepEqual([unassessed.summary.status,unassessed.summary.total,unassessed.summary.classificationStatus],
		['not_assessed',null,'not_assessed']);
	const review=run({evidence:[gpa],context:{...context,discipline:'warning',disability:true}});
	assert.deepEqual([review.summary.status,review.summary.total,review.summary.classificationStatus],['available',0,'requires_review']);
});
