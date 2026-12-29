import { readActivityBasePolicyProof } from '../../src/services/ActivityAwardEligibility.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compileTrainingPolicy } from '../../src/services/TrainingPolicyCompiler.ts';
import { officialBaseIdentity, officialBaseContext, usesOfficialBase, matchesOfficialBase } from '../../src/services/OfficialBase.ts';
import { boundDeclarativePolicyCategories, validateDeclarativePolicyEntry } from '../../src/services/TrainingPolicyDeclarativeEvaluation.ts';
import { resolveTrainingPolicyEntitlements } from '../../src/services/TrainingPolicyEntitlement.ts';

function load(profile:string) {
	const compiled = compileTrainingPolicy(readFileSync(new URL('../../../db/datasets/handbook-policy-'+profile+'.json',import.meta.url)));
	assert.equal(compiled.status,'valid');
	return compiled.interpretation;
}
const policy = load('b1');
const successor = load('b1-school-wide');
const legacy = load('d4');
const snapshot = { participants:[{ student:{ studentNumber:'S', registrationId:'R', studentName:'Test' },
	attendedSessionIds:['1'],attendedCount:1 }] };
const subject = { studentId:'S',semesterId:'20261',inventoryComplete:true };
const expected = [
 [
  "1.9.seminar",
  5
 ],
 [
  "2.2.course-feedback",
  5
 ],
 [
  "2.3.social-survey",
  5
 ],
 [
  "3.1.university-or-higher",
  10
 ],
 [
  "3.1.faculty",
  5
 ],
 [
  "3.3.mobilization",
  5
 ],
 [
  "3.8.admission-career-fair",
  5
 ],
 [
  "3.9.university-history",
  5
 ],
 [
  "3.10.consultation-dialogue",
  5
 ],
 [
  "4.2.blood-donation",
  10
 ],
 [
  "4.5.donation-drive",
  3
 ],
 [
  "4.6.public-education",
  10
 ]
] as const;

test('B1 pins the complete internal Base set and changes neither D4 package', () => {
	assert.equal(usesOfficialBase(policy),true);
	assert.equal(usesOfficialBase(successor),true);
	assert.equal(usesOfficialBase({ ...successor,policyKey:successor.policyKey+'-copy' }),false);
	assert.deepEqual(successor.rules,policy.rules);
	assert.equal(usesOfficialBase({...policy,packageDigest:successor.packageDigest}),false);
	assert.equal(usesOfficialBase({...successor,packageDigest:policy.packageDigest}),false);
	const original = JSON.parse(readFileSync(new URL('../../../db/datasets/handbook-policy-b1.json',import.meta.url),'utf8'));
	const updated = JSON.parse(readFileSync(new URL('../../../db/datasets/handbook-policy-b1-school-wide.json',import.meta.url),'utf8'));
	assert.equal(updated.definition.populationRef,'school-wide');
	assert.deepEqual(updated,{...original,definition:{...original.definition,id:successor.policyKey,populationRef:'school-wide'}});
	updated.definition.populationRef='standard-full-time';
	assert.equal(compileTrainingPolicy(Buffer.from(JSON.stringify(updated))).status,'invalid');
	const mutated=JSON.parse(readFileSync(new URL('../../../db/datasets/handbook-policy-b1.json',import.meta.url),'utf8'));
	mutated.definition.source.note='changed';
	assert.equal(compileTrainingPolicy(Buffer.from(JSON.stringify(mutated))).status,'invalid');
	assert.equal(usesOfficialBase({ ...policy,packageDigest:'a'.repeat(64) }),false);
	assert.equal(usesOfficialBase(legacy),false);
	assert.equal(usesOfficialBase(load('d4-school-wide')),false);
	assert.deepEqual(Object.values(policy.rules).filter(row=>row!==undefined).filter(row=>row.baseProjection !== 'none' && row.rule.metadata.points>0)
		.map(row=>[row.rule.ruleKey,row.rule.metadata.points]).sort(),[...expected].sort());
	assert.deepEqual(policy.rules,legacy.rules);
	assert.equal(officialBaseIdentity(policy,'A','20261','S','2.2.confirmed-zero',snapshot),null);
	assert.equal(officialBaseIdentity(policy,'A','20261','S','',snapshot),null);
});

for (const [ruleKey,points] of expected) test(ruleKey+' accepts only the eligible official subject and exact amount',()=>{
	const proof = officialBaseIdentity(policy,'A','20261','S',ruleKey,snapshot)!;
	assert.ok(proof);
	const context = officialBaseContext(proof);
	assert.deepEqual(Object.keys(context.facts),['participation.officialEligible']);
	assert.equal(context.attestation,undefined);
	assert.equal(proof.unit.kind,ruleKey.startsWith('2.2.') ? 'semester' : 'occurrence');
	const candidate = { id:'native:1',sourceRef:'native:1',sourceRevision:'1',ruleKey,activityId:'A',context };
	const evaluated = resolveTrainingPolicyEntitlements(policy,subject,[candidate]);
	assert.equal(evaluated.kind,'resolved');
	assert.equal(evaluated.outcomes[0].state,'effective');
	assert.equal(evaluated.outcomes[0].points,points);
	assert.equal(evaluated.subtotals.get(policy.rules[ruleKey]!.category),BigInt(points));
	const entry = { kind:'rule',ruleKey } as const;
	assert.notEqual(validateDeclarativePolicyEntry(policy,{ ...entry,points:points+1 },context).status,'eligible');
	assert.notEqual(validateDeclarativePolicyEntry(policy,entry,{ ...context, facts:{} }).status,'eligible');
	assert.notEqual(validateDeclarativePolicyEntry(policy,entry,{ ...context, officialBase:undefined }).status,'eligible');
	assert.notEqual(validateDeclarativePolicyEntry(legacy,entry,{ ...context, officialBase:undefined }).status,'eligible');
	assert.equal(officialBaseIdentity(policy,'A','20261','absent',ruleKey,snapshot),null);
	assert.equal(matchesOfficialBase({ ...proof, registrationId:'other' },proof),false);
	const history = [{ value:{ ...candidate,context:{ ...context,semesterId:'20251' } },policy }];
	assert.notEqual(resolveTrainingPolicyEntitlements(policy,subject,[candidate],undefined,history).outcomes[0].state,'effective');
});

test('external 4.2 still requires independent donation and certificate evidence',()=>{
	const ruleKey='4.2.blood-donation';
	const unit = { kind:'occurrence',occurrenceKind:policy.rules[ruleKey]!.group.occurrenceKind!,occurrenceRef:'event' } as const;
	const context = { lane:'recognition',subjectRef:'S',semesterId:'20261',unit,
		facts:{ 'donation.successful':{ status:'verified',value:true } } } as const;
	const entry = { kind:'rule',ruleKey } as const;
	assert.notEqual(validateDeclarativePolicyEntry(policy,entry,context).status,'eligible');
	assert.equal(validateDeclarativePolicyEntry(policy,entry,{ ...context, facts:{ ...context.facts,
		'donation.certificateVerified':{ status:'verified',value:true } } }).status,'eligible');
});

test('semester confirmation is idempotent and has no measured zero claim',()=>{
	const ruleKey=expected.find(([key])=>key.startsWith('2.2.'))![0];
	const candidates=['A','B'].map(activityId=>{
		const proof=officialBaseIdentity(policy,activityId,'20261','S',ruleKey,snapshot)!;
		return { id:'native:'+activityId,sourceRef:'native:'+activityId,sourceRevision:'1',
			ruleKey,activityId,context:officialBaseContext(proof) };
	});
	const result=resolveTrainingPolicyEntitlements(policy,subject,candidates);
	assert.deepEqual(result.outcomes.map(item=>item.state),['effective','duplicate']);
	assert.deepEqual(result.outcomes.map(item=>item.points),[5,null]);
	assert.equal(result.subtotals.get(2),5n);
});

test('committed reader requires exact snapshot, actor, binding and active Registration without review records',async()=>{
	const ruleKey=expected[0][0];
	const binding={ activityId:'A',semesterId:'20261',mode:'required_numeric_base',baseRuleKey:ruleKey,
		policyKey:policy.policyKey,interpretationRevision:policy.revision };
	const source={ kind:'resolved',binding,compiled:{ interpretation:policy } } as const;
	const identity=officialBaseIdentity(policy,'A','20261','S',ruleKey,snapshot)!;
	const effect={ studentId:'S',ruleKey,state:'effective',points:5,officialBase:identity };
	const version={ auditId:'1',confirmedByUserId:'staff',version:1,evidenceKey:'key',scoringSemesterId:'20261',
		snapshot:{ ...snapshot,sessions:[{ sessionId:'1' }],evidence:{policy:{activityBinding:binding}},confirmation:{baseScores:[effect]} } };
	let active=true;
	const db={query:async(sql:string)=>{
		if (sql.includes('has_table_privilege')) return { rows:[{allowed:true}] };
		if (sql.includes('ActivityTrainingPolicy')) return { rows:[binding] };
		if (sql.includes('ParticipationListVersion')) return { rows:[version] };
		if (sql.includes('Registration')) return { rows:[{active}] };
		assert.fail(sql);
	}};
	const verify=()=>readActivityBasePolicyProof(db as never,'A','S','20261',source as never,ruleKey);
	assert.equal((await verify()).kind,'verified');
	Object.assign(effect,{recordId:'mixed'});
	assert.equal((await verify()).kind,'unavailable');
	Reflect.deleteProperty(effect,'recordId');
	const historic = { ...version.snapshot, sessions:[] };
	assert.equal((await readActivityBasePolicyProof(db as never,'A','S','20261',source as never,ruleKey,historic as never,effect)).kind,'verified');
	active=false;
	assert.equal((await verify()).kind,'unavailable');
	active=true;
	version.auditId='';
	assert.equal((await verify()).kind,'unavailable');
	version.auditId='1';
	effect.officialBase={ ...identity, activityId:'tampered' };
	assert.equal((await verify()).kind,'unavailable');
});

test('B1 applies the existing category ceiling',()=>{
	const category=policy.rules[expected[0][0]]!.category;
	const limit=policy.categoriesById[category]!.cap!;
	assert.ok(limit>0);
	const bounded=boundDeclarativePolicyCategories(policy,new Map([[category,BigInt(limit+30)]]));
	assert.equal(bounded.status,'bounded');
	assert.equal(bounded.total,limit);
});

test('two sources on the same official occurrence cannot both earn',()=>{
	const ruleKey=expected[0][0];
	const identity=officialBaseIdentity(policy,'A','20261','S',ruleKey,snapshot)!;
	const context=officialBaseContext(identity);
	const rows=['participation','appeal'].map(id=>({ id,sourceRef:id,sourceRevision:'1',ruleKey,activityId:'A',context }));
	const result=resolveTrainingPolicyEntitlements(policy,subject,rows);
	assert.ok(result.outcomes.filter(row=>row.state==='effective').length<=1);
});

test('D4 requires the reviewed event even with a proposed official roster',async()=>{
	let reads=0;
	const connector={ query:async(sql:string)=>{
		assert.match(sql,/TrainingEvidenceReview/);
		assert.match(sql,/fact_attestation/);
		reads++;
		return { rows:[] };
	}};
	const bound={ kind:'resolved',compiled:{ interpretation:legacy,policyKey:legacy.policyKey } };
	const result=await readActivityBasePolicyProof(connector as never,'A','S','20261',bound as never,
		expected[0][0],{ ...snapshot,sessions:[] });
	assert.equal(result.kind,'unavailable');
	assert.equal(reads,1);
});

test('no eligible snapshot identity for absence, duplicate subjects or unregistered rows',()=>{
	const ruleKey=expected[0][0];
	const participant=snapshot.participants[0];
	for (const participants of [
		[{ ...participant,attendedCount:0,attendedSessionIds:[] }],
		[participant,participant],
		[{ ...participant,student:{ ...participant.student,registrationId:'' } }],
	]) assert.equal(officialBaseIdentity(policy,'A',subject.semesterId,subject.studentId,ruleKey,{ participants }),null);
});
