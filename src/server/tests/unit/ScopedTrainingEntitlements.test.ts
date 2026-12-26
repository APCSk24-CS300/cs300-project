import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { PoolClient } from 'pg';
import { policyOccurrenceEntitlementRef } from '../../src/services/TrainingPolicyOccurrence.ts';
import { compileTrainingPolicy } from '../../src/services/TrainingPolicyCompiler.ts';
import { boundDeclarativePolicyCategories } from '../../src/services/TrainingPolicyDeclarativeEvaluation.ts';
import type { DeclarativePolicyPackage } from '../../src/services/TrainingPolicyDeclarativeModel.ts';
import { policyProofContext, type BoundEvidencePolicy, type PolicyProof } from '../../src/services/TrainingEvidenceProof.ts';
import { resolveTrainingPolicyEntitlements, type PolicyEntitlementCandidate } from '../../src/services/TrainingPolicyEntitlement.ts';
import { readTrainingPolicyEntitlements } from '../../src/services/TrainingEvidenceOccurrence.ts';

const studentId = 'scoped-student';
const earlier = '701';
const later = '702';
const team = '5.3.team-or-award';
const contest = '3.1.university-or-higher';
const stamp = '2026-01-01T00:00:00Z';
const actor = 'test-reviewer';
const verified = <T>(value:T) => ({ status:'verified' as const, value });

function load(name: string) {
	const compiled = compileTrainingPolicy(readFileSync(new URL(`../../../db/datasets/handbook-policy-${name}.json`,import.meta.url)));
	assert.equal(compiled.status,'valid');
	return compiled;
}
const d1 = load('d1');
const d4 = load('d4');

function sealed(compiled: BoundEvidencePolicy['compiled'], semesterId: string): BoundEvidencePolicy {
	const receipt = {
		...compiled.scope, policyKey:compiled.policyKey, packageDigest:compiled.digest, evaluator:compiled.evaluator,
		schemaVersion:compiled.schemaVersion, canonicalization:compiled.canonicalization, publicationRef:'publication:' + semesterId,
		approvedByUserId:actor, publishedByUserId:actor, approvalAuthorityRef:'fixture-owner',
		approvalRef:'approval:' + semesterId, approvedAt:stamp, publishedAt:stamp,
	};
	const binding = {
		...receipt, semesterId, interpretationRevision:compiled.evaluator, assignedByUserId:actor,
		bindingRef:'binding:' + semesterId, mode:'prospective' as const, boundAt:stamp,
	};
	return { kind:'resolved',profile:'declarative',compiled,binding,receipt };
}

function proof(bound: BoundEvidencePolicy, ruleKey: string, lane: PolicyProof['lane'], occurrenceRef?: string,
	achievementRef?: string, activityId: string | null = null): PolicyProof {
	const group = bound.compiled.interpretation.rules[ruleKey]!.group;
	return {
		version:1, studentId, semesterId:bound.binding.semesterId, activityId, ruleKey, lane,
		packageDigest:bound.compiled.digest,populationRef:bound.binding.populationRef,eligible:true,
		unit:group.scope === 'semester' ? { kind:'semester' } : { kind:'occurrence',occurrenceKind:group.occurrenceKind!,occurrenceRef:occurrenceRef! },
		...(achievementRef && { achievementRef }),
		source:lane === 'recognition' ? { kind:'request_evidence',requestId:'9',evidenceId:'2',revision:'1' } :
			{ kind:'manager_review',evidenceId:'reviewed-document',revision:'1' },
		review:{ id:lane === 'recognition' ? '9' : 'review-1',revision:1,reviewer:actor,
			authority:lane === 'recognition' ? 'request_review' : 'manager_review' },
		facts:ruleKey === contest ? { 'competition.qualifyingType':verified(true),
			'competition.firstRoundCompleted':verified(true), 'event.organizingLevel':verified('university' as const) } : {},
	};
}

function candidate(id: string, value: PolicyProof): PolicyEntitlementCandidate {
	return { id, sourceRef:id, sourceRevision:'1',ruleKey:value.ruleKey,activityId:value.activityId,
		achievementRef:value.achievementRef,context:policyProofContext(value,value.activityId ?
			{ 'participation.officialEligible':verified(true) } : {}) };
}

function ledger(value: PolicyProof, id = 'ledger-1', revision = 1) {
	const compiled = value.semesterId === earlier ? d1 : d4;
	const capability = compiled.interpretation.rules[value.ruleKey]!;
	return { id, revision, semesterId:value.semesterId, activityId:value.activityId,
		group:capability.group.key, occurrenceRef:value.unit.kind === 'occurrence' ? value.unit.occurrenceRef : null,
		policyKey:compiled.policyKey,ruleKey:value.ruleKey,interpretationRevision:compiled.evaluator,
		reviewId:value.review.id,reviewRevision:value.review.revision,reviewer:actor,proof:value,
		auditId:'audit-' + revision,points:capability.rule.metadata.points,matched:true,candidate:true,
		requestEffect:false,unverified:false,assessmentProof:false };
}

type Score = {
	semesterId: string; activityId: string | null; occurrenceRef: string | null;
	decision?: { policyProof: PolicyProof };
};

function fixture(state: {
	terms: BoundEvidencePolicy[];
	evidence?: ReturnType<typeof ledger>[];
	scores?: Score[];
	inventoryComplete?: boolean;
}) {
	const sealReads: string[] = [];
	const lookups: unknown[][] = [];
	const historical = (sql:string,[,term,refs,occurrence]:unknown[],rows: readonly (Score | ReturnType<typeof ledger>)[]) => {
		if (!refs) {
			assert.match(sql, /semester_id=\$2/);
			return rows.filter(row => row.semesterId === term);
		}
		assert.match(sql, /semester_id<>\$2/);
		assert.match(sql, /occurrence_ref=ANY\(\$3/);
		assert.match(sql, /achievementRef.*=ANY\(\$3/);
		lookups.push(refs as unknown[]);
		return rows.filter(row => {
			if (row.semesterId === term) return false;
			const proof = 'proof' in row ? row.proof : row.decision?.policyProof;
			return [row.activityId,row.occurrenceRef,proof?.achievementRef].some(ref => (refs as string[]).includes(ref!)) ||
				occurrence && !row.occurrenceRef && !row.activityId && !proof;
		});
	};
	const db = { query: async (sql: string, values: unknown[] = []) => {
		if (sql.includes('AS allowed')) return { rows:[{ allowed:true }] };
		if (sql.includes('has_function_privilege')) return { rows:[{ available:true }] };
		if (sql.includes('AS complete')) return { rows:[{ complete:state.inventoryComplete !== false }] };
		if (sql.includes('AS held')) return { rows:[{ held:false }] };
		if (sql.includes('FROM "ActivityTrainingPolicy" b JOIN')) {
			assert.match(sql, /b.semester_id=\$3/);
			return { rows:[] };
		}
		if (sql.includes('AS consistent')) return { rows:historical(sql,values,state.scores ?? []) };
		if (sql.includes('AS "assessmentProof"')) return { rows:historical(sql,values,state.evidence ?? []) };
		if (sql.includes('read_training_policy_binding_seal_v1')) {
			sealReads.push(values[0] as string);
			assert.equal(values.length,2);
			const source = state.terms.find(term => term.binding.semesterId === values[0]);
			return { rows:source ? [{ key:source.compiled.policyKey,metadata:source.compiled.canonicalPackage,
				binding:source.binding,receipt:source.receipt,storageValid:true }] : [] };
		}
		assert.fail('Unexpected inventory query: ' + sql);
	} } as PoolClient;
	return { db, sealReads, lookups };
}

test('target reads derive references from committed evidence and ignore unrelated historical revisions', async () => {
	const source = sealed(d1,earlier);
	const target = sealed(d4,later);
	const current = ledger(proof(target,team,'non_activity','target-event','target-achievement'));
	const different = ledger(proof(source,team,'non_activity','source-event','source-achievement'),'different');
	const state = { terms:[source], evidence:[current,different], scores:[
		{ semesterId:earlier,activityId:'old-native',occurrenceRef:'old-contest' },
		{ semesterId:earlier,activityId:null,occurrenceRef:'old-recognition' },
	] };
	const { db,sealReads,lookups } = fixture(state);
	const read = () => readTrainingPolicyEntitlements(db,target,studentId,{ kind:'read',semesterId:later });
	const first = await read();
	assert.equal(first.kind,'resolved');
	assert.deepEqual(first.outcomes,[{ id:current.id,points:15,state:'effective' }]);
	assert.deepEqual(first.subtotals,new Map([[5,15n]]));
	assert.deepEqual(lookups,[['target-event','target-achievement'],['target-event','target-achievement']]);
	different.revision++;
	assert.equal((await read()).comparison,first.comparison);
	assert.deepEqual(sealReads,[]);
});

test('source amount, population and seal are checked for relevant Recognition in both term directions', async () => {
	const pkg = structuredClone(d1.canonicalPackage) as DeclarativePolicyPackage;
	pkg.definition.id = 'scoped-test-source';
	pkg.definition.populationRef = 'school-wide';
	pkg.definition.categories.find(({ category }) => category === 5)!.cap = 24;
	const original = pkg.rules.find(({ ruleKey }) => ruleKey === team)!;
	const sourceRule = '5.3.synthetic-original';
	original.ruleKey = original.metadata.id = sourceRule;
	original.metadata.points = 13;
	pkg.definition.localization.find(({ kind,key }) => kind === 'rule' && key === team)!.key = sourceRule;
	const changed = compileTrainingPolicy(Buffer.from(JSON.stringify(pkg)));
	assert.equal(changed.status,'valid');
	for (const [sourceTerm,targetTerm] of [[earlier,later],[later,earlier]]) {
		const source = sealed(changed,sourceTerm);
		const target = sealed(d4,targetTerm);
		const historic = proof(source,sourceRule,'recognition','original-edition','shared-achievement');
		const score = {
			id:'9', activityId:null,semesterId:sourceTerm,policyKey:changed.policyKey,ruleKey:sourceRule,
			consistent:true,origin:null,points:'13',recognitionId:'3',occurrenceRef:'original-edition',
			interpretationRevision:changed.evaluator,entitlementRef:policyOccurrenceEntitlementRef(studentId,'original-edition','5.3'),
			decision:{ requestId:'9',revision:1,reviewer:actor,policyProof:historic },
		};
		const state = { terms:[source],scores:[score] };
		const { db,sealReads } = fixture(state);
		const read = () => readTrainingPolicyEntitlements(db,target,studentId,{ kind:'read',semesterId:targetTerm },[],undefined,{
			candidate:candidate('proposal',proof(target,team,'recognition','candidate-edition','shared-achievement')),
		});
		const first = await read();
		assert.equal(first.kind,'resolved');
		assert.deepEqual(first.outcomes,[{ id:'proposal',state:'held',points:null,reason:'CROSS_TERM_POLICY_REVIEW' }]);
		assert.equal(first.subtotals.size,0);
		assert.deepEqual(sealReads,[sourceTerm]);
		score.decision.policyProof.source.revision = '2';
		score.decision.revision = score.decision.policyProof.review.revision = 2;
		assert.notEqual((await read()).comparison,first.comparison);
		score.points = '15';
		assert.equal((await read()).kind,'unavailable');
		score.points = '13';
		score.decision.policyProof.packageDigest = d4.digest;
		assert.equal((await read()).kind,'unavailable');
		score.decision.policyProof.packageDigest = changed.digest;
		state.terms.length = 0;
		assert.equal((await read()).kind,'unavailable');
	}
});

test('opaque prior scores hold an occurrence but cannot contaminate a standalone semester rule', async () => {
	const target = sealed(d4,later);
	const { db,lookups } = fixture({ terms:[],scores:[{ semesterId:earlier,activityId:null,occurrenceRef:null }] });
	const read = (selected:PolicyProof) => readTrainingPolicyEntitlements(db,target,studentId,{ kind:'read',semesterId:later },[],undefined,{
		candidate:candidate('proposed',selected),
	});
	assert.equal((await read(proof(target,'1.1.compliance','non_activity'))).kind,'resolved');
	assert.deepEqual(lookups,[]);
	assert.equal((await read(proof(target,team,'recognition','proposed-event'))).kind,'unavailable');
	const denied = fixture({ terms:[],inventoryComplete:false });
	assert.equal((await readTrainingPolicyEntitlements(denied.db,target,studentId,{ kind:'read',semesterId:later })).kind,'unavailable');
});

test('native duplicates and existing allow edges hold across terms without carrying historical points or caps', () => {
	const source = sealed(d1,earlier);
	const target = sealed(d4,later);
	const native = candidate('native',proof(source,contest,'base_activity','old-competition','old-achievement','same-activity'));
	const boundNative = candidate('target-native',proof(target,contest,'base_activity','new-competition','new-achievement','same-activity'));
	const award = (ref:string) => candidate(ref,proof(target,team,'non_activity',ref,ref));
	const resolve = (current:PolicyEntitlementCandidate[], prior:PolicyEntitlementCandidate[]) =>
		resolveTrainingPolicyEntitlements(d4.interpretation,{ studentId,semesterId:later,inventoryComplete:true },
			current,undefined,prior.map(value => ({ value,policy:value === native ? d1.interpretation : d4.interpretation })));
	assert.equal(resolve([boundNative],[native]).outcomes[0].reason,'CROSS_TERM_DUPLICATE');
	const result = resolve([award('first'),award('second'),award('third')],[native]);
	assert.equal(result.subtotals.get(5),45n);
	const capped = boundDeclarativePolicyCategories(d4.interpretation,result.subtotals);
	assert.equal(capped.status,'bounded');
	assert.equal(capped.categories.find(({ category }) => category === 5)?.effective,30n);
	const olderD4 = sealed(d4,earlier);
	const sameAchievement = candidate('team',{
		...proof(olderD4,'3.6.representative-team','recognition','competition','first'),
		facts:{ 'team.representativeMember':verified(true),'team.representativeLevel':verified('university' as const),
			'competition.teamCount':verified(4) },
	});
	assert.equal(resolve([award('first')],[sameAchievement]).outcomes[0].reason,'CROSS_TERM_DUPLICATE');
});
