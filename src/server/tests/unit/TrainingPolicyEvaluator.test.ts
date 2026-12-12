import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trainingPolicySeed } from '../helpers/trainingPolicySeed.ts';
import { interpretationRevision, loadTrainingPolicy, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { boundPolicyCategories, classifyTrainingPolicyScore, evaluateTrainingPolicy, validateTrainingPolicyEntry,
	type ClassificationContext, type EffectivePolicyInput, type PolicyEvaluationInput } from '../../src/services/TrainingPolicyEvaluator.ts';

const metadata = trainingPolicySeed();
const policy = loadTrainingPolicy(policyKey, interpretationRevision, metadata)!;
const ordinary = { discipline: 'none', disability: false, suspended: false, expelled: false } as const;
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
