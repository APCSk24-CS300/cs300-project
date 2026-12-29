import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { boundPolicyCategories, civicOrientationDeduction, classifyTrainingPolicyScore, evaluateTrainingPolicy, aggregateAssessedSemesters, validateTrainingPolicyEntry,
	type EffectivePolicyInput, type PolicyEvaluationInput } from '../../src/services/TrainingPolicyEvaluator.ts';
import { configuredPolicyRevision, handbookPolicyKey, loadTrainingPolicy, type PolicyMetadata } from '../../src/services/TrainingPolicyInterpretation.ts';

const read = (path: string) => readFileSync(new URL('../../../../' + path, import.meta.url), 'utf8');
const migration = read('src/db/migrations/037_handbook_training_policy.sql');
const metadata = JSON.parse(migration.split('$handbook$')[1]) as PolicyMetadata;
const policy = loadTrainingPolicy(handbookPolicyKey,configuredPolicyRevision,metadata)!;
const context = { discipline:'none',disability:false,suspended:false,expelled:false } as const;

test('the 51 sections and 75 rule variants match the prepared specification and pinned SQL metadata', () => {
	const source = JSON.parse(read('docs/assets/handbook-catalogue.json'));
	assert.deepEqual(metadata.sections,source.sections);
	assert.equal(metadata.sections.length,51);
	assert.equal(new Set(metadata.rules.map(row => row.ruleKey)).size,75);
	assert.equal(policy.rules.size,75);
	assert.deepEqual(policy.config?.categories,source.categories);
	const assessment = policy.config!.assessment;
	assert.equal(assessment.minimum,source.assessment.minimum);
	assert.equal(assessment.maximum,source.assessment.maximum);
	assert.equal(assessment.classificationMode,source.assessment.classificationMode);
	assert.deepEqual(assessment.thresholds,source.assessment.classificationThresholds.map((band: { minimum: number }) => band.minimum).reverse());
	for (const row of source.rules) {
		const persisted = metadata.rules.find(r => r.ruleKey === row.ruleKey)!;
		assert.equal(persisted.sectionKey,row.sectionKey);
		assert.equal(persisted.metadata.points,row.points);
		assert.equal(persisted.metadata.sourceFrequency,row.sourceFrequency);
		assert.equal(persisted.metadata.category,row.category);
		assert.ok(String(persisted.metadata.description).startsWith(row.description));
		if (row.sourceFrequency.startsWith('Unspecified')) {
			const rule = policy.rules.get(row.ruleKey)!;
			assert.equal(row.projectFrequency,source.projectDefaults.unspecifiedFrequency);
			assert.equal(persisted.metadata.projectFrequency,row.projectFrequency);
			assert.equal(rule.config?.frequency,row.projectFrequency);
			assert.equal(rule.scope,'semester');
		}
	}
	const specification = read('docs/assets/training-score-policy.md').split('## 8.')[0];
	const tables = new Map<string, number[]>();
	for (const [,section,points] of specification.matchAll(/^\| (\d\.\d+) \| [^|]+ \| ([+-]\d+) \|/gm)) {
		tables.set(section,[...(tables.get(section) ?? []),Number(points)]);
	}
	for (const [section,points] of tables) {
		assert.deepEqual(source.rules.filter((rule: { sectionKey:string }) => rule.sectionKey === section)
			.map((rule: { points:number }) => rule.points),points,section);
	}
	assert.equal(tables.size,51);
	const tampered = structuredClone(metadata);
	tampered.rules[0].metadata.points = 20;
	assert.equal(loadTrainingPolicy(handbookPolicyKey,configuredPolicyRevision,tampered),undefined);
	assert.equal(loadTrainingPolicy(handbookPolicyKey,'function7-v2.2',metadata),undefined);
});

function entry(ruleKey: string, occurrenceRef = ruleKey, options: Partial<EffectivePolicyInput> = {}): EffectivePolicyInput {
	return { id:ruleKey, studentId:'student', semesterId:'1',state:'confirmed',entry:{ kind:'rule',ruleKey },
		occurrenceRef,eligibility:'verified',provenance:'verified',...options };
}
function evaluate(contributions: EffectivePolicyInput[], options: Partial<PolicyEvaluationInput> = {}) {
	return evaluateTrainingPolicy({ policy,studentId:'student',semesterId:'1',contributions,orientation:'unknown',
		classification:context,...options });
}

test('handbook GPA and feedback bands preserve exact boundary and verified-zero semantics', () => {
	for (const [group, inputs, expected] of [
		['gpa',[4.9,5,6.5,8,9,10],[0,5,7,10,15,15]],
		['gpa-improvement',[0.05,0.1,0.2,0.4,0.6,0.8],[0,2,4,6,8,10]],
		['course-feedback',[0.5,0.5001,1],[0,5,5]],
	] as const) {
		assert.deepEqual(inputs.map(measurement => {
			const value = validateTrainingPolicyEntry(policy,{ kind:'measurement',group,measurement });
			return value.kind === 'accepted' ? value.points : value.kind;
		}),expected);
	}
	assert.equal(validateTrainingPolicyEntry(policy,{ kind:'measurement',group:'gpa',measurement:10.1 }).kind,'invalid');
	assert.equal(validateTrainingPolicyEntry(policy,{ kind:'rule',ruleKey:'1.3.maintain-excellent' }).kind,'unsupported');
	assert.equal(validateTrainingPolicyEntry(policy,{ kind:'rule',ruleKey:'4.3.long' }).kind,'unsupported');
});

test('the final semester total clamps after category caps and signed deductions', () => {
	const capped = boundPolicyCategories([30n,20n,25n,25n,30n,-25n],'unknown',policy);
	assert.equal(capped.total,100);
	assert.equal(capped.semesterCapExcess,5);
	assert.equal(boundPolicyCategories([30n,20n,25n,25n,20n,-45n],'unknown',policy).total,75);
	const attendance = entry('6.4.incomplete-attendance');
	const failures = [attendance,entry('6.4.failed-assessment','another-round'),entry('6.2.residence-failure')];
	const negative = evaluate(failures);
	assert.deepEqual(negative.categories[5],{ raw:'-45',maximum:null,effective:-45,overridden:false });
	assert.equal(negative.status,'available');
	assert.equal(negative.total,0);
	assert.deepEqual(negative.classification,{status:'classified',grade:'poor'});
	assert.equal(negative.contributionEffects.get(attendance.id)?.points,'-20');
	assert.equal(evaluate([attendance,entry('6.4.failed-assessment',attendance.occurrenceRef)]).status,'integrity_exception');
	const result = evaluate([entry('1.1.compliance'),entry('1.2.gpa-9'),entry('1.9.seminar'),...failures.slice(1)],
		{ orientation:'mandatory_not_completed' });
	assert.equal(result.categories[0].raw,'35');
	assert.equal(result.total,5);
	assert.equal(result.categories[1].overridden,false);
});

test('award exclusions use the underlying occurrence and frequency derives from the configured group', () => {
	const prize = evaluate([entry('5.1.international-medal','same'),entry('5.1.national-medal','same'),
		entry('5.2.highest-prize','same'),entry('5.2.other-prize','different')]);
	assert.equal(prize.total,23);
	assert.deepEqual(prize.excludedIds,['5.1.national-medal','5.2.highest-prize']);
	const competingRoles = evaluate([
		entry('1.6.first-round','same-competition',{ firstRoundCompleted:true }),
		entry('1.7.organizer','same-competition'),
	]);
	assert.equal(competingRoles.total,null);
	assert.ok(competingRoles.issues.some(issue => issue.reason === 'occurrence_overlap_requires_review'));
	assert.equal(evaluate([entry('5.11.tuition-relief'),entry('5.9.disability')]).total,10);
	const paper = entry('5.4.international-paper','other',{ id:'another-paper' });
	assert.equal(evaluate([paper,entry('5.4.international-paper')]).categories[4].raw,'50');
	const blood = entry('4.2.blood-donation');
	assert.equal(evaluate([blood]).total,10);
	assert.equal(evaluate([blood,{ ...blood,id:'different-source',occurrenceRef:'other-donation' }]).status,'integrity_exception');
	const firstRound = entry('1.6.first-round');
	assert.equal(evaluate([firstRound]).status,'incomplete');
	assert.equal(evaluate([{ ...firstRound,firstRoundCompleted:true }]).total,5);
	assert.equal(evaluate([entry('6.5.reprimand'),entry('6.6.warning')]).status,'incomplete');
});

test('assessment decisions preserve numeric results, classification and assessed-semester population', () => {
	const state = (handbookStatus: NonNullable<typeof context & PolicyEvaluationInput['classification']>['handbookStatus']) =>
		evaluate([],{ classification:{...context,handbookStatus} });
	assert.equal(state('temporary_leave').total,50);
	assert.equal(state('completed_program_awaiting_graduation_eligibility').status,'not_assessed');
	assert.equal(evaluate([],{ classification:{...context,expelled:true} }).status,'not_assessed');
	const score = evaluate([entry('1.1.compliance'),entry('1.2.gpa-9'),entry('2.1.compliance'),entry('2.2.course-feedback'),
		entry('3.6.representative-team'),entry('4.2.blood-donation'),entry('5.9.disability'),entry('6.5.reprimand')],
		{ classification:{...context,discipline:'reprimand',disability:true} });
	assert.equal(score.total,75);
	assert.deepEqual(score.classification,{status:'classified',grade:'fairly_good'});
	assert.equal(aggregateAssessedSemesters([80,90,null],policy),85);
	assert.equal(aggregateAssessedSemesters([null],policy),null);
});

test('fractional scores select continuous grades before any presentation rounding', () => {
	const assessment = policy.config!.assessment;
	for (const [value,grade] of [
		[0,'poor'],[34.99,'poor'],[35,'weak'],[49.99,'weak'],[50,'average'],
		[64.99,'average'],[65,'fairly_good'],[79.99,'fairly_good'],[80,'good'],
		[89.99,'good'],[90,'excellent'],[100,'excellent'],
	] as const) {
		assert.deepEqual(classifyTrainingPolicyScore(value,context,assessment),{ status:'classified',grade });
	}
	const mean = aggregateAssessedSemesters([80,79,null],policy);
	assert.equal(mean,79.5);
	assert.deepEqual(classifyTrainingPolicyScore(mean,context,assessment),{ status:'classified',grade:'fairly_good' });
	assert.deepEqual(classifyTrainingPolicyScore(94.5,{ ...context,discipline:'warning' },assessment),
		{ status:'classified',grade:'average' });
	assert.equal(classifyTrainingPolicyScore(89.99,context).status,'requires_review');
});

test('the Topic A/B helper calculates separate -20 and -10 outcomes', () => {
	assert.equal(civicOrientationDeduction({ topicACompleted:true,topicBCompletedCount:2,postASubmitted:true }),null);
	assert.deepEqual(civicOrientationDeduction({ topicACompleted:false,topicBCompletedCount:1,postASubmitted:false }),
		{ ruleKey:'6.4.incomplete-attendance',category:6,points:-20 });
	assert.deepEqual(civicOrientationDeduction({ topicACompleted:true,topicBCompletedCount:2,postASubmitted:false }),
		{ ruleKey:'6.4.failed-assessment',category:6,points:-10 });
	assert.deepEqual(civicOrientationDeduction({ topicACompleted:false,topicBCompletedCount:2,postASubmitted:true }),
		{ ruleKey:'6.4.failed-assessment',category:6,points:-10 });
	assert.deepEqual(civicOrientationDeduction({ topicACompleted:true,topicBCompletedCount:1,postASubmitted:true }),
		{ ruleKey:'6.4.failed-assessment',category:6,points:-10 });
});

test('a generic orientation status leaves Handbook deductions to reviewed round evidence', () => {
	const entries = [entry('1.1.compliance'),entry('1.2.gpa-9')];
	const options = { orientation:'mandatory_not_completed' } as const;
	const statusOnly = evaluate(entries,options);
	assert.equal(statusOnly.status,'available');
	assert.deepEqual(statusOnly.categories[5],{ raw:'0',maximum:null,effective:0,overridden:false });
	assert.equal(statusOnly.total,30);
	assert.equal(statusOnly.categories[1].overridden,false);
	assert.equal(statusOnly.breakdown.has('6.4.incomplete-attendance'),false);
	assert.equal(evaluate([],options).status,'no_records');
	const withEvidence = evaluate([...entries,entry('6.4.failed-assessment','reviewed-round')],options);
	assert.equal(withEvidence.total,20);
	assert.deepEqual(withEvidence.breakdown.get('6.4.failed-assessment'),{ raw:'-10',effective:'-10' });
	assert.equal(withEvidence.breakdown.has('6.4.incomplete-attendance'),false);
});
