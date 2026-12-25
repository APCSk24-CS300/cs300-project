import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { trainingPolicySeed } from '../helpers/trainingPolicySeed.ts';
import { compileTrainingPolicy, interpretationRevision, loadTrainingPolicy, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { resolveTrainingPolicyEntitlements, type PolicyEntitlementCandidate } from '../../src/services/TrainingPolicyEntitlement.ts';
import { officialPolicyFacts, policyProofContext, type PolicyProof } from '../../src/services/TrainingEvidenceProof.ts';
import { parseEvidenceUpload } from '../../src/services/TrainingEvidenceReview.ts';
import { courseFeedbackFacts } from '../../src/services/TrainingPolicyFacts.ts';
import { selectBand, validateDeclarativePolicyEntry } from '../../src/services/TrainingPolicyDeclarativeEvaluation.ts';
import { declarativeRecognitionRules } from '../../src/services/RecognitionApproval.ts';
import { nonActivityRules } from '../../src/services/NonActivityAppealApproval.ts';
import type { PolicyUnit, ScopedPolicyFacts } from '../../src/services/TrainingPolicyEvaluator.ts';
import { boundPolicyCategories, classifyTrainingPolicyScore, evaluateTrainingPolicy, validateTrainingPolicyEntry,
	type ClassificationContext, type EffectivePolicyInput, type PolicyEvaluationInput } from '../../src/services/TrainingPolicyEvaluator.ts';

const metadata = trainingPolicySeed();
const policy = loadTrainingPolicy(policyKey, interpretationRevision, metadata)!;
const ordinary = { discipline: 'none', disability: false, suspended: false, expelled: false } as const;

const handbook = compileTrainingPolicy(readFileSync(new URL('../fixtures/handbook-v3-a1.json', import.meta.url)));
const evidenceSubject = { studentId:'S', semesterId:'5101', inventoryComplete:true };
const verified = <T>(value:T) => ({ status:'verified' as const,value });

function scopedProof(ruleKey:string,lane:PolicyProof['lane'],unit:PolicyUnit,facts:ScopedPolicyFacts):PolicyProof {
	assert.equal(handbook.status,'valid');
	return { version:1,ruleKey,packageDigest:handbook.digest,populationRef:handbook.scope.populationRef,lane,unit,facts,eligible:true,
		studentId:'S',semesterId:'5101',activityId:unit.kind === 'semester' ? null : 'ACT',
		source:{ kind:'manager_review',evidenceId:'verified-fixture',revision:'7' },
		review:{ id:'review',revision:1,reviewer:'manager',authority:'manager_review' } };
}

test('C1 separates official participation and proof outcomes for an exact donation', () => {
	assert.equal(handbook.status,'valid');
	const proof = scopedProof('4.2.blood-donation','base_activity',{ kind:'occurrence',occurrenceKind:'donation',occurrenceRef:'donation-1' },{
		'donation.successful':verified(true),'donation.certificateVerified':verified(true),
	});
	const participants = [{ student:{ registrationId:'21',studentNumber:'S',studentName:'Student' },attendedSessionIds:['1'],attendedCount:1 }];
	const official = officialPolicyFacts({ participants,sessions:[{ sessionId:'1' }] },'S');
	const evaluate = (facts:ScopedPolicyFacts,active = true) => validateDeclarativePolicyEntry(handbook.interpretation,
		{ kind:'rule',ruleKey:proof.ruleKey },policyProofContext({ ...proof,facts },active ? official :
			officialPolicyFacts({ participants,sessions:[{ sessionId:'1' }] },'S',false))).status;
	assert.equal(evaluate(proof.facts),'eligible');
	assert.equal(evaluate({ 'donation.successful':verified(true) }),'unavailable');
	assert.equal(evaluate({ ...proof.facts,'donation.certificateVerified':verified(false) }),'ineligible');
	assert.equal(evaluate(proof.facts,false),'ineligible');
});

test('C2 verifies counts, strict half, zero, unknown and final-year feedback before resolving an independent survey', () => {
	assert.equal(handbook.status,'valid');
	const policy = handbook.interpretation;
	const assessment = (facts:ScopedPolicyFacts) => {
		const band = selectBand(policy,'2.2',courseFeedbackFacts(facts));
		const ruleKey = 'capability' in band ? band.capability.rule.ruleKey : '2.2.course-feedback';
		const proof = scopedProof(ruleKey,'base_activity',{ kind:'semester' },facts);
		return { id:'course',sourceRef:'ledger:course',sourceRevision:'1',ruleKey,activityId:null,context:policyProofContext(proof) };
	};
	const counts = (completed:number,registered = 6) => ({ 'academic.registeredCourses':verified(registered),
		'academic.completedCourseFeedback':verified(completed),'academic.finalYear':verified(false) });
	const survey = scopedProof('2.3.social-survey','reviewed_activity',{ kind:'occurrence',occurrenceKind:'survey',occurrenceRef:'survey-1' },{
		'survey.qualifyingType':verified<'social'>('social'),'survey.completed':verified(true),
	});
	const surveyCandidate = { id:'survey',sourceRef:'ledger:survey',sourceRevision:'1',ruleKey:survey.ruleKey,activityId:'ACT',
		context:policyProofContext(survey,{ 'participation.officialEligible':verified(true) }) };
	const outcomes = (...items:PolicyEntitlementCandidate[]) => resolveTrainingPolicyEntitlements(policy,evidenceSubject,items).outcomes;
	assert.deepEqual(outcomes(assessment(counts(3)),surveyCandidate).map(row=>row.points),[0,5]);
	assert.deepEqual(outcomes(assessment(counts(4)),surveyCandidate).map(row=>row.points),[5,5]);
	assert.equal(outcomes(assessment(counts(0)))[0].points,0);
	assert.equal(outcomes(assessment(counts(0,0)))[0].state,'not_applicable');
	assert.equal(outcomes(assessment({ ...counts(4),'academic.registeredCourses':{ status:'unknown' } }))[0].state,'held');
	const final = { ...counts(4),'academic.finalYear':verified(true) };
	assert.equal(outcomes(assessment(final))[0].state,'held');
	assert.equal(outcomes(assessment({ ...final,'academic.programFeedbackCompleted':verified(false) }))[0].state,'ineligible');
	assert.equal(outcomes(assessment({ ...final,'academic.programFeedbackCompleted':verified(true) }))[0].points,5);
	assert.equal(outcomes(assessment(counts(5000000,9999999)))[0].points,5);
	const first = assessment(counts(3));
	const corrected = assessment(counts(4));
	assert.equal(resolveTrainingPolicyEntitlements(policy,evidenceSubject,[first,surveyCandidate],{
		currentId:first.id,expectedRevision:'1',replacement:corrected,
	}).outcomes.find(row=>row.id==='course')?.points,5);
});

test('C3 CSV and XLSX preserve the same structured proof as JSON', async () => {
	const proof = { ruleKey:'3.2.health-title',lane:'reviewed_activity',packageDigest:'a'.repeat(64),populationRef:'fixture',
		unit:{ kind:'occurrence',occurrenceKind:'health_title',occurrenceRef:'title-1' },
		source:{ kind:'manager_review',evidenceId:'issuer',revision:'7' },facts:{ 'health.titleVerified':verified(true) },eligible:true };
	const csv = 'studentNumber,groupKey,reason,policyProof\nS,3.2,Verified title,"' + JSON.stringify(proof).replaceAll('"','""') + '"\n';
	const workbook = readFileSync(new URL('../fixtures/r6c-structured-review.xlsx',import.meta.url));
	const [csvRow] = await parseEvidenceUpload('proof.csv',Buffer.from(csv));
	const [workbookRow] = await parseEvidenceUpload('proof.xlsx',workbook);
	assert.deepEqual(csvRow,workbookRow);
	assert.deepEqual(csvRow.policyProof,proof);
});
function contender(group: string, id = group, ruleIndex = 0): PolicyEntitlementCandidate {
	assert.equal(handbook.status, 'valid');
	const capability = handbook.interpretation.rulesByGroup[group]![ruleIndex];
	const { rule } = capability;
	const lane = rule.metadata.scoring.allowedLanes[0];
	const unit: PolicyUnit = capability.group.scope === 'semester' ? { kind:'semester' } :
		{ kind:'occurrence', occurrenceKind:capability.group.occurrenceKind!, occurrenceRef:'edition-1' };
	const facts = Object.fromEntries((rule.metadata.scoring.allOf ?? []).map(fact =>
		[fact.fact,{ status:'verified', value:Array.isArray(fact.value) ? fact.value[0] : fact.value }])) as ScopedPolicyFacts;
	return { id, sourceRef:'ledger:'+id, sourceRevision:'1', ruleKey:rule.ruleKey, activityId:'activity-1', achievementRef:'achievement-1',
		context:{ subjectRef:'S', semesterId:'5101', lane, unit,
			facts:{ ...facts, ...(lane === 'base_activity' && { 'participation.officialEligible':{ status:'verified', value:true } }) },
			attestation:{ ruleKey:rule.ruleKey, packageDigest:handbook.digest, subjectRef:'S', semesterId:'5101', lane, unit, eligible:true } } };
}

test('C4 admits only an explicit Recognition lane and arbitrates verified competition proof with native Base', () => {
	assert.equal(handbook.status,'valid');
	assert.deepEqual(declarativeRecognitionRules(handbook),[]);
	const input = JSON.parse(JSON.stringify(handbook.canonicalPackage)) as typeof handbook.canonicalPackage;
	const ruleKey = '3.1.university-or-higher';
	const rule = input.rules.find(rule => rule.ruleKey === ruleKey)!;
	(rule.metadata.scoring.allowedLanes as string[]).push('recognition');
	const compiled = compileTrainingPolicy(Buffer.from(JSON.stringify(input)));
	assert.equal(compiled.status,'valid');
	assert.deepEqual(declarativeRecognitionRules(compiled).map(choice => choice.rule.ruleKey),[ruleKey]);
	const unit = { kind:'occurrence',occurrenceKind:'competition',occurrenceRef:'verified-contest' } as const;
	const facts = { 'competition.qualifyingType':verified(true),'event.organizingLevel':verified('university' as const) };
	const base = { ...scopedProof(ruleKey,'base_activity',unit,facts),packageDigest:compiled.digest };
	const manual = { ...base,lane:'recognition' as const,activityId:null };
	const candidate = (id:string,proof:PolicyProof) => ({ id,sourceRef:id,sourceRevision:'1',ruleKey,activityId:proof.activityId,
		context:policyProofContext(proof,proof.lane === 'base_activity' ? { 'participation.officialEligible':verified(true) } : {}) });
	const resolve = (...items:PolicyEntitlementCandidate[]) => resolveTrainingPolicyEntitlements(compiled.interpretation,evidenceSubject,items).outcomes;
	assert.equal(resolve(candidate('manual',manual))[0].state,'held');
	const completed = { ...facts,'competition.firstRoundCompleted':verified(true) };
	const recognition = candidate('manual',{ ...manual,facts:completed });
	const native = candidate('native',{ ...base,facts:completed });
	assert.equal(resolve(recognition)[0].points,10);
	assert.deepEqual(resolve(recognition,native).map(row => row.state),['held','held']);
	assert.deepEqual(resolve(native,recognition),resolve(recognition,native));
	const different = candidate('manual',{ ...manual,facts:completed,unit:{ ...unit,occurrenceRef:'independent-contest' } });
	assert.deepEqual(resolve(native,different).map(row => row.points),[10,10]);
});

test('R6C follow-up admits measured correction bands and reserves Activity-owned groups', () => {
	assert.equal(handbook.status,'valid');
	const choices = (group:string) => nonActivityRules({ compiled:handbook },group).map(item => item.rule.ruleKey);
	assert.deepEqual(choices('1.1'),['1.1.compliance']);
	assert.ok(choices('5.1').includes('5.1.national-medal'));
	assert.ok(choices('5.1').includes('5.1.international-medal'));
	assert.ok(choices('1.2').includes('1.2.gpa-8'));
	const band = selectBand(handbook.interpretation,'1.2',{ 'academic.gpa':verified('8.5') });
	assert.ok('capability' in band && band.capability.rule.metadata.points === 10);
	assert.deepEqual(choices('2.2'),[]);
	assert.deepEqual(choices('3.1'),[]);
});

test('R6C follow-up 2.2 uses verified official participation and exact semester bands', () => {
	assert.equal(handbook.status,'valid');
	const evaluate = (completed:number,active:boolean,program?:boolean) => {
		const ruleKey = completed > 3 ? '2.2.course-feedback' : '2.2.confirmed-zero';
		const proof = { ...scopedProof(ruleKey,'base_activity',{ kind:'semester' },{
			'academic.registeredCourses':verified(6),'academic.completedCourseFeedback':verified(completed),
			'academic.finalYear':verified(completed > 3),...(program !== undefined && { 'academic.programFeedbackCompleted':verified(program) }),
		}),activityId:'survey' };
		return validateDeclarativePolicyEntry(handbook.interpretation,{ kind:'rule',ruleKey },
			policyProofContext(proof,{ 'participation.officialEligible':verified(active) }));
	};
	assert.equal(evaluate(3,true).status,'confirmed_zero');
	assert.equal(evaluate(4,true,true).status,'eligible');
	assert.equal(evaluate(4,true).status,'unavailable');
	assert.equal(evaluate(4,true,false).status,'ineligible');
	assert.equal(evaluate(4,false,true).status,'ineligible');
});

test('R6B resolves all v3 compatibility edges in both input orders', () => {
	assert.equal(handbook.status, 'valid');
	assert.equal(handbook.canonicalPackage.definition.relationships.length, 17);
	for (const edge of handbook.canonicalPackage.definition.relationships) {
		const from = contender(edge.sourceGroup, 'from');
		const to = contender(edge.targetGroup, 'to');
		const expected = edge.op === 'allow' ? ['effective','effective'] :
			edge.op === 'priority' ? ['effective','suppressed'] : ['held','held'];
		const resolved = resolveTrainingPolicyEntitlements(handbook.interpretation,evidenceSubject,[from,to]);
		assert.deepEqual(resolved.outcomes.map(row => row.state), expected, JSON.stringify(edge));
		assert.deepEqual(resolveTrainingPolicyEntitlements(handbook.interpretation,evidenceSubject,[to,from]),resolved);
	}
});

test('R6B allowances are pairwise and unresolved identities hold material overlap', () => {
	assert.equal(handbook.status, 'valid');
	const first = contender('1.6'), middle = contender('5.2'), last = contender('3.6');
	const resolve = (...rows: PolicyEntitlementCandidate[]) =>
		resolveTrainingPolicyEntitlements(handbook.interpretation,evidenceSubject,rows);
	assert.deepEqual(resolve(first,middle,last).outcomes.map(row => row.state), ['held','held','effective']);
	const priority = contender('5.1');
	assert.equal(resolve({ ...priority, achievementRef:undefined },middle).outcomes[1].state,'held');
	const unrelated = { ...middle, achievementRef:'other-achievement', context:{
		...middle.context, unit:{ kind:'occurrence' as const,occurrenceKind:'prize' as const,occurrenceRef:'other-edition' },
	} };
	unrelated.context.attestation = { ...middle.context.attestation!, unit: unrelated.context.unit };
	assert.deepEqual(resolve(priority,unrelated).outcomes.map(row => row.state), ['effective','effective']);
	const discipline = contender('6.5');
	const repeated = contender('6.5','later');
	const unit = { kind:'occurrence' as const, occurrenceKind:'disciplinary_decision' as const, occurrenceRef:'other-decision' };
	repeated.context = { ...repeated.context, unit, attestation: { ...repeated.context.attestation!, unit } };
	assert.deepEqual(resolve(discipline,repeated).outcomes.map(row => row.state), ['held','held']);
});

test('R6B separates highest variants, alias replay, cross-term duplicates and correction authority', () => {
	assert.equal(handbook.status, 'valid');
	const high = contender('5.2','high'), low = contender('5.2','low',1);
	const resolve = (...rows: PolicyEntitlementCandidate[]) =>
		resolveTrainingPolicyEntitlements(handbook.interpretation,evidenceSubject,rows);
	assert.deepEqual(resolve(low,high).outcomes.map(row => row.state), ['effective','suppressed']);
	const amendedPrize = { ...high,context:{ ...high.context,unit:{ kind:'occurrence' as const,occurrenceKind:'prize' as const,occurrenceRef:'amended-prize' } } };
	amendedPrize.context.attestation = { ...high.context.attestation!,unit:amendedPrize.context.unit };
	assert.deepEqual(resolve(low,amendedPrize).outcomes.map(row => row.state), ['effective','suppressed']);
	assert.deepEqual(resolve(high,{ ...high, id:'replay' }).outcomes.map(row => row.state), ['effective','duplicate']);
	const wrongTerm = { ...high, id:'other-term',sourceRef:'ledger:other-term', context:{ ...high.context,
		semesterId:'5102', attestation:{ ...high.context.attestation!, semesterId:'5102' } } };
	assert.deepEqual(resolveTrainingPolicyEntitlements(handbook.interpretation,evidenceSubject,[high],undefined,[
		{ value:wrongTerm, policy:handbook.interpretation },
	]).outcomes.map(row => row.reason), ['CROSS_TERM_DUPLICATE']);
	assert.equal(resolveTrainingPolicyEntitlements(handbook.interpretation,{ ...evidenceSubject, inventoryComplete:false },[high]).kind,'unavailable');
	assert.equal(resolveTrainingPolicyEntitlements(handbook.interpretation,evidenceSubject,[low], {
		currentId:low.id, expectedRevision:'stale', replacement:high,
	}).kind,'conflict');
	assert.equal(resolveTrainingPolicyEntitlements(handbook.interpretation,evidenceSubject,[low], {
		currentId:low.id, expectedRevision:'1', replacement:high,
	}).outcomes[0].id,'high');
	const unknown = { ...high,context:{ ...high.context, facts:{} } };
	assert.deepEqual(resolve(unknown,low).outcomes.map(row => row.state), ['held','held']);
});
const ruleCases: [string, string, Record<string, number>][] = [
	['R01','1.1',{ compliance:5, violation:-10 }],
	['R02','1.2',{ 'gpa-pass':5, 'gpa-good':7, 'gpa-excellent':10 }],
	['R03','1.2',{ 'improvement-0':2,'improvement-1':4,'improvement-2':6,'improvement-3':8,'improvement-4':10 }],
	['R04','1.3.1',{ participation:5,first:10,second:9,third:8,consolation:7,'higher-prize':15 }],
	['R05','1.3.2',{ participation:5,first:10,second:9,third:8,consolation:7,'higher-prize':15,organizer:10,collaborator:5 }],
	['R06','1.3.3',{ club:5 }], ['R07','1.3.4',{ seminar:5 }], ['R08','1.3.5',{ paper:10 }],
	['R09','2.1',{ compliance:15,reprimand:-5,warning:-15 }],
	['R10','2.2',{ promotion:5,award:5 }], ['R11','2.3',{ security:5,'security-award':10,team:5,leader:10 }],
	['R14','3.1',{ participation:3,semifinal:5,first:10,second:9,third:8,consolation:7,organizer:5,collaborator:3 }],
	['R15','3.2',{ healthy:3 }], ['R16','3.3',{ education:5 }],
	['R17','3.4',{ participation:7,leader:10,distinguished:9 }], ['R18','3.5',{ mobilization:3 }],
	['R19','3.6',{ club:5 }], ['R20','4.1',{ blood:5 }], ['R21','4.2',{ volunteer:5,organizer:2 }],
	['R22','4.3',{ community:5,recognition:5 }], ['R23','4.4',{ community:5 }], ['R24','4.5',{ security:5,award:10 }],
	['R25','4.6',{ compliance:10,violation:-15 }], ['R26','5.1',{ outstanding:5,good:4,satisfactory:2,failure:-2 }],
	['R27','5.2',{ attendance:5,contribution:5,peer:1 }], ['R28','6.1',{ university:5,higher:10 }],
	['R29','6',{ '2.orphan':20,'3.hardship':20 }],
];

test('R01–R29 fixture covers every seeded rule exactly once', () => {
	const keys = ruleCases.flatMap(([, section, entries]) => Object.keys(entries).map(key => section + '.' + key))
		.concat(['2.4.survey', '2.5.absence']).sort();
	assert.equal(keys.length, 74);
	assert.deepEqual(keys, metadata.rules.map(rule => rule.ruleKey).sort());
	assert.equal(policy.rules.size, 74);
	assert.equal(metadata.sections.length, 29);
	assert.equal(loadTrainingPolicy(policyKey, interpretationRevision, { ...metadata, rules: metadata.rules.slice(1) }), undefined);
	assert.equal(loadTrainingPolicy(policyKey, 'unknown-revision', metadata), undefined);
});

for (const [id, section, entries] of ruleCases) {
	for (const [name, expected] of Object.entries(entries)) {
		const ruleKey = section + '.' + name;
		test(id + ' ' + ruleKey, () => {
			const result = validateTrainingPolicyEntry(policy, { kind: 'rule', ruleKey });
			assert.equal(result.kind, 'accepted');
			assert.equal(result.points, expected);
		});
	}
}

function credit(ruleKey: string, suffix = ruleKey, occurrenceRef = suffix,
	extras: Partial<EffectivePolicyInput> = {}): EffectivePolicyInput {
	return { id: suffix, studentId: 'student', semesterId: '1', state: 'confirmed', provenance: 'verified',
		eligibility: 'verified', entry: { kind: 'rule', ruleKey }, occurrenceRef, requiredSessionsMet: true, ...extras };
}
function evaluate(contributions: EffectivePolicyInput[], overrides: Partial<PolicyEvaluationInput> = {}) {
	return evaluateTrainingPolicy({ policy, studentId: 'student', semesterId: '1', classification: ordinary,
		orientation: 'not_applicable', contributions, ...overrides });
}
function events(rule: string, count: number) {
	return Array.from({ length: count }, (_, index) => credit(rule, rule + ':' + index));
}

test('A01–A03 independent category bounds and semester cap', () => {
	for (const [raw, expected, total] of [
		[[28,23,18,30,8,15], [20,23,18,25,8,15], 100],
		[[10,15,5,10,5,10], [10,15,5,10,5,10], 55],
		[[-10,15,-3,0,-2,0], [0,15,0,0,0,0], 15],
	] as const) {
		const result = boundPolicyCategories(raw.map(BigInt), 'not_applicable');
		assert.deepEqual(result.categories.map(category => category.effective), expected);
		assert.deepEqual(result.categories.map(category => category.raw), raw.map(String));
		assert.equal(result.total, total);
	}
});
test('A04–A07 signed breaches and corrected compliance', () => {
	assert.equal(evaluate(events('1.1.violation', 2)).categories[0].raw, '-20');
	assert.equal(evaluate([credit('1.2.gpa-excellent'), credit('1.3.5.paper'), credit('1.1.violation')]).total, 10);
	assert.equal(evaluate([credit('1.1.compliance', 'old', 'old', { state: 'revoked' }), credit('1.1.violation')]).categories[0].raw, '-10');
	assert.equal(evaluate([...events('2.1.reprimand', 2), credit('2.1.warning')]).categories[1].raw, '-25');
	assert.equal(evaluate([credit('2.1.compliance'), credit('2.1.reprimand')]).categories[1].raw, '-5');
});
test('A08–A11 research prizes and exclusive contestant replacements', () => {
	const participation = credit('1.3.1.participation', 'participation', 'program');
	const first = credit('1.3.1.first', 'first', 'program', { replacesId: 'second' });
	assert.equal(evaluate([participation, first]).total, 15);
	assert.equal(evaluate([participation, first, credit('1.3.1.second', 'second', 'program')]).total, 15);
	assert.equal(evaluate([credit('1.3.2.participation', 'base', 'contest'),
		credit('1.3.2.first', 'winner', 'contest', { replacesId: 'base' })]).total, 10);
	const sports = [credit('3.1.participation', 'initial', 'sport'),
		credit('3.1.semifinal', 'semi', 'sport', { replacesId: 'initial' }),
		credit('3.1.second', 'second', 'sport', { replacesId: 'semi' })];
	assert.equal(evaluate(sports).total, 9);
	assert.equal(evaluate([credit('3.1.first', 'winner', 'sport', { requiredSessionsMet: false })]).total, null);
});
test('A12–A17 occurrence caps and unrestricted distinct evidence', () => {
	for (const [rule, count, raw, effective] of [
		['1.3.4.seminar', 4, '20', '10'], ['3.3.education', 3, '15', '10'],
		['3.5.mobilization', 5, '15', '12'], ['4.4.community', 3, '15', '10'],
		['4.1.blood', 6, '30', '30'], ['1.3.5.paper', 2, '20', '20'],
	] as const) assert.deepEqual(evaluate(events(rule, count)).breakdown.get(rule), { raw, effective });
	const seminars = events('1.3.4.seminar', 3);
	assert.equal(evaluate(seminars).total, 10);
	assert.equal(evaluate(seminars.slice(1)).total, 10);
	assert.equal(evaluate(events('4.1.blood', 6)).total, 25);
});
test('A18–A19 repeat playback and semester-specific assessments', () => {
	const club = credit('1.3.3.club');
	assert.equal(evaluate([club, { ...club }]).total, 5);
	const hobby = credit('3.6.club');
	assert.equal(evaluate([hobby]).total, 5);
	assert.equal(evaluate([{ ...hobby, semesterId: '2' }], { semesterId: '2' }).total, 5);
	assert.equal(evaluate([club, { ...club, id: 'different-record' }]).status, 'integrity_exception');
});
test('A20–A25 verified supplementary cases and prerequisites', () => {
	for (const [base, award, total] of [
		['2.2.promotion','2.2.award',10], ['2.3.security','2.3.security-award',15],
		['2.3.team','2.3.leader',15], ['4.5.security','4.5.award',15],
	] as const) {
		const supplement = credit(award, award, 'same');
		assert.equal(evaluate([credit(base, base, 'same'), supplement]).total, total);
		assert.equal(evaluate([supplement]).status, 'integrity_exception');
		assert.equal(evaluate([credit(base), supplement]).status, 'integrity_exception');
	}
	const campaign = evaluate(['participation','leader','distinguished'].map(role => credit('3.4.' + role, role, 'campaign')));
	assert.equal(campaign.categories[2].raw, '26');
	assert.equal(campaign.total, 20);
});
test('A26–A30 officer and legal corrections, exclusions and incentives', () => {
	const officer = credit('5.1.good', 'officer');
	const failure = credit('5.1.failure', 'failure', 'officer', { replacesId: 'officer' });
	assert.equal(evaluate([officer, failure]).categories[4].raw, '-2');
	assert.equal(evaluate([officer, credit('5.2.contribution')]).total, 4);
	const nonOfficer = evaluate(['attendance','contribution','peer'].map(role => credit('5.2.' + role)));
	assert.equal(nonOfficer.categories[4].raw, '11');
	assert.equal(nonOfficer.total, 10);
	assert.equal(evaluate([credit('4.6.compliance', 'old'),
		credit('4.6.violation', 'now', 'event', { replacesId:'old' })]).categories[3].raw, '-15');
	assert.equal(evaluate([credit('6.2.orphan'), credit('6.3.hardship')]).categories[5].raw, '40');
	assert.equal(evaluate([credit('6.2.orphan'), credit('6.3.hardship')]).total, 20);
});
test('R12 A31–A32 reviewed survey integers and one effective assessment', () => {
	for (const points of [0,7,10,-1,11,7.5]) {
		assert.equal(validateTrainingPolicyEntry(policy, { kind:'rule', ruleKey:'2.4.survey', points }).kind,
			[0,7,10].includes(points) ? 'accepted' : 'invalid');
	}
	const survey = (points: number, id: string, replacesId?: string) => credit('2.4.survey', id, id, {
		entry: { kind:'rule', ruleKey:'2.4.survey', points }, replacesId,
	});
	assert.equal(evaluate([survey(4,'old'), survey(7,'new','old')]).total, 7);
});
test('A33–A34 discrete GPA and improvement, confirmed zero, unknown and absent', () => {
	for (const [group, accepted, invalid] of [
		['gpa',[0,5,7,10],6], ['gpa-improvement',[0,2,4,6,8,10],7],
	] as const) {
		for (const points of accepted) {
			const entry = { kind:'points', group, points } as const;
			assert.equal(validateTrainingPolicyEntry(policy, entry).kind, 'accepted');
			assert.equal(evaluate([credit('unused','gpa','gpa',{ entry })]).total, points);
		}
		assert.equal(validateTrainingPolicyEntry(policy, { kind:'points',group,points:invalid }).kind, 'invalid');
	}
	assert.equal(evaluate([]).status, 'no_records');
	assert.equal(evaluate([]).assessmentStates.has('gpa'), false);
	const unknown = credit('unused','gpa','gpa',{ entry:{ kind:'unknown',group:'gpa' },state:'unknown' });
	assert.equal(evaluate([unknown], { requiredGroups:['gpa'] }).status, 'incomplete');
	assert.equal(evaluate([unknown]).assessmentStates.get('gpa'), 'unknown');
});
test('R13 A35–A37 orientation override and absence of automatic topic deductions', () => {
	const points = [credit('2.1.compliance'), credit('2.4.survey','survey','survey',
		{ entry:{ kind:'rule', ruleKey:'2.4.survey', points:8 } })];
	for (const [status, total] of [['completed',23],['mandatory_not_completed',0],['completed',23],['unknown',null]] as const) {
		const result = evaluate([...points, credit('2.5.absence','orientation','orientation',{ entry:{ kind:'orientation',status } })],
			{ orientation:'unknown' });
		assert.equal(result.categories[1].raw, '23');
		assert.equal(result.total, total);
	}
	assert.equal(evaluate([credit('topic.B')]).status, 'unavailable');
});
test('A39–A40 unsupported policy, unsafe origin, rejected new fractions and preserved historic decimals', () => {
	assert.equal(evaluate([credit('4.1.blood')],{ policy:undefined }).status, 'unavailable');
	assert.equal(evaluate([credit('4.1.blood','x','x',{ provenance:'unresolved' })]).status, 'integrity_exception');
	for (const points of [5.5,6]) assert.equal(validateTrainingPolicyEntry(policy,{ kind:'rule',ruleKey:'4.1.blood',points }).kind,'invalid');
	const result = evaluate([credit('4.1.blood','x','x',{ effectivePoints:'5.50' })]);
	assert.equal(result.total, null);
	assert.equal(result.contributions[0].effectivePoints,'5.50');
});
test('O01–O04 withhold overlapping eligible roles or identities, preserve standalone effects', () => {
	for (const pair of [['4.2.volunteer','4.2.organizer'],['4.3.community','4.3.recognition'],
		['1.3.2.participation','1.3.2.organizer'],['4.4.community','4.3.community']]) {
		const records = pair.map(rule => credit(rule,rule,'same'));
		assert.equal(evaluate([records[0]]).status,'available');
		assert.equal(evaluate(records).status,'integrity_exception');
	}
});
const classifications: [string, number[], Partial<ClassificationContext>, string[]][] = [
	['C01',[0,34],{},['poor','poor']], ['C02',[35,49],{},['weak','weak']],
	['C03',[50,64],{},['average','average']], ['C04',[65,79],{},['fairly_good','fairly_good']],
	['C05',[80,89],{},['good','good']], ['C06',[90,100],{},['excellent','excellent']],
	['C07',[95,40],{ discipline:'reprimand' },['fairly_good','weak']],
	['C08',[95,30],{ discipline:'warning' },['average','poor']], ['C09',[45,95],{ disability:true },['fairly_good','excellent']],
	['C10',[95,45],{ discipline:'warning',disability:true },['requires_review','requires_review']],
	['C11',[95,45],{ discipline:'reprimand',disability:true },['fairly_good','fairly_good']],
	['C12',[90],{ suspended:true },['not_assessed']], ['C12',[90],{ expelled:true },['not_assessed']],
	['C13',[80],{},['good']],
];
for (const [id,scores,context,expected] of classifications) test(id + ' classification ' + JSON.stringify(context), () => {
	assert.deepEqual(scores.map(score => {
		const result = classifyTrainingPolicyScore(score,{ ...ordinary,...context });
		return result.status === 'classified' ? result.grade : result.status;
	}), expected);
});
test('C14 missing classification context leaves a resolved numeric score intact', () => {
	const result = evaluate([credit('4.1.blood')],{ classification:undefined });
	assert.equal(result.total,5);
	assert.equal(result.classification.status,'incomplete');
});
