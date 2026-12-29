import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { trainingPolicySeed } from '../helpers/trainingPolicySeed.ts';
import { compileTrainingPolicy, configuredPolicyRevision, distinctEntitlementRevision, handbookPolicyKey,
	interpretationRevision, loadTrainingPolicy, metadataFingerprint, policyKey,
	type DeclarativePolicyInterpretation } from '../../src/services/TrainingPolicyInterpretation.ts';
import { boundDeclarativePolicyCategories, classifyDeclarativePolicyScore, evaluateDeclarativeAssessmentCoverage,
	evaluatePolicyPredicates, validateDeclarativePolicyEntry, type DeclarativeCandidateContext, type DeclarativeEntryResult, type PolicyUnit,
	type ScopedPolicyFacts } from '../../src/services/TrainingPolicyEvaluator.ts';
import type { DeclarativePolicyPackage, PolicyPredicate, PolicyValidationCode } from '../../src/services/TrainingPolicyDeclarativeModel.ts';

type FactValues = Record<string, boolean | string | number>;
interface Contributor {
	id: string;
	ruleKey: string;
	occurrenceId: string | null;
	facts: FactValues;
	attestation?: boolean;
}
type Mutation = { op: 'replace' | 'add'; path: string; value: unknown };
interface Vector {
	id: string;
	policy: 'A' | 'B' | 'C';
	input: { contributors?: Contributor[]; candidate?: Contributor; context?: FactValues; mutations?: Mutation[] };
	expected: {
		code?: PolicyValidationCode;
		status?: string;
		total?: number | null;
		gradeKey?: string;
		maximum?: number;
		effectState?: string;
		excluded?: Record<string, string>;
		categoryEffective?: Record<string, number>;
		categoryOrder?: number[];
	};
}

const fixture = (name: string) => readFileSync(new URL('../fixtures/' + name + '.json', import.meta.url));
const vectors = JSON.parse(fixture('training-policy-a1-vectors').toString('utf8')) as {
	defaultContext: FactValues;
	policies: Record<'A' | 'B' | 'C', DeclarativePolicyPackage>;
	vectors: Vector[];
};
const packageFor = (key: 'A' | 'B' | 'C') => structuredClone(vectors.policies[key]);
const compiled = (value: object) => expectValid(compileTrainingPolicy(Buffer.from(JSON.stringify(value))));
const ordinary = facts(vectors.defaultContext);

function expectValid(result: ReturnType<typeof compileTrainingPolicy>) {
	assert.equal(result.status, 'valid', JSON.stringify(result.status === 'invalid' ? result.issues : []));
	return result;
}

function expectIssues(value: object | Uint8Array, code: PolicyValidationCode, path?: string) {
	const result = compileTrainingPolicy(value instanceof Uint8Array ? value : Buffer.from(JSON.stringify(value)));
	assert.equal(result.status, 'invalid');
	assert.ok(result.issues.some(issue => issue.code === code && (path === undefined || issue.path === path)), JSON.stringify(result.issues));
	return result.issues;
}

function facts(values: FactValues): ScopedPolicyFacts {
	return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { status: 'verified', value }]));
}

function points(result: DeclarativeEntryResult) {
	assert.ok(result.status === 'eligible' || result.status === 'confirmed_zero', JSON.stringify(result));
	return result.points;
}

function context(policy: DeclarativePolicyInterpretation, candidate: Contributor): DeclarativeCandidateContext {
	const { rule, group } = policy.rules[candidate.ruleKey]!;
	const lane = rule.metadata.scoring.allowedLanes[0];
	const unit: PolicyUnit = group.scope === 'semester' ? { kind: 'semester' } :
		{ kind: 'occurrence', occurrenceKind: group.occurrenceKind!, occurrenceRef: candidate.occurrenceId! };
	const base = { lane, unit, subjectRef: 'student-fixture', semesterId: '5101' };
	return {
		...base, facts: facts(candidate.facts),
		...(candidate.attestation && { attestation: { ...base, eligible: true, ruleKey: rule.ruleKey, packageDigest: policy.packageDigest } }),
	};
}

function applyMutations(value: object, mutations: Mutation[]) {
	for (const mutation of mutations) {
		const path = mutation.path.slice(1).split('/');
		const key = path.pop()!;
		const parent = path.reduce((row, segment) => row[segment] as Record<string, unknown>, value as Record<string, unknown>);
		if (key === '-' && Array.isArray(parent) && mutation.op === 'add') parent.push(mutation.value);
		else parent[key] = mutation.value;
	}
}

for (const vector of vectors.vectors.filter(row => row.input.mutations)) {
	test(vector.id + ' rejects the mutated policy with the expected diagnostic', () => {
		const candidate = packageFor(vector.policy);
		applyMutations(candidate, vector.input.mutations!);
		expectIssues(candidate, vector.expected.code!);
	});
}

for (const vector of vectors.vectors.filter(row => row.input.contributors)) {
	test(vector.id + ' evaluates amounts, category bounds and grades from compiled metadata', () => {
		const { interpretation: policy } = compiled(packageFor(vector.policy));
		const subtotals = new Map<number, bigint>();
		for (const candidate of vector.input.contributors!) {
			const result = validateDeclarativePolicyEntry(policy, { kind: 'rule', ruleKey: candidate.ruleKey }, context(policy, candidate));
			if (vector.expected.excluded?.[candidate.id] === 'VERIFIED_INELIGIBLE') {
				assert.equal(result.status, 'ineligible');
				continue;
			}
			assert.ok(result.status === 'eligible' || result.status === 'confirmed_zero', JSON.stringify(result));
			if (vector.expected.effectState) assert.equal(result.status, vector.expected.effectState);
			// A01 supplies the post-arbitration membership oracle. B2 owns selection
			// and suppression; this test verifies the inputs and numeric projections.
			if (vector.expected.excluded?.[candidate.id]) continue;
			subtotals.set(result.category, (subtotals.get(result.category) ?? 0n) + BigInt(result.points));
		}
		const bounded = boundDeclarativePolicyCategories(policy, subtotals);
		assert.equal(bounded.status, 'bounded');
		assert.equal(bounded.total, vector.expected.total);
		if (vector.expected.maximum !== undefined) assert.equal(policy.assessment.maximum, vector.expected.maximum);
		if (vector.expected.categoryOrder) assert.deepEqual(bounded.categories.map(category => category.category), vector.expected.categoryOrder);
		for (const [id, effective] of Object.entries(vector.expected.categoryEffective ?? {})) {
			assert.equal(bounded.categories.find(category => category.category === Number(id))?.effective, BigInt(effective));
		}
		assert.deepEqual(classifyDeclarativePolicyScore(policy, bounded.total, ordinary),
			{ status: 'classified', total: bounded.total, gradeKey: vector.expected.gradeKey });
	});
}

test('N04 and N08 hold missing eligibility facts and conflicting assessment exceptions', () => {
	const { interpretation: policy } = compiled(packageFor('A'));
	const missing = vectors.vectors.find(vector => vector.id === 'N04')!;
	const candidate = missing.input.candidate!;
	assert.deepEqual(validateDeclarativePolicyEntry(policy, { kind: 'rule', ruleKey: candidate.ruleKey }, context(policy, candidate)),
		{ status: 'unavailable', group: '4.2', code: missing.expected.code });
	const conflict = vectors.vectors.find(vector => vector.id === 'N08')!;
	assert.deepEqual(classifyDeclarativePolicyScore(policy, 60, facts(conflict.input.context!)), conflict.expected);
});

const corrected = expectValid(compileTrainingPolicy(fixture('handbook-v3-a1')));
const handbook = corrected.interpretation;

test('corrected compile-only catalogue preserves the published award IDs and amounts with v3 lanes, units and sparse edges', () => {
	const historical = JSON.parse(readFileSync(new URL('../../../../docs/assets/handbook-catalogue.json', import.meta.url), 'utf8')) as {
		rules: { ruleKey: string; points: number }[];
	};
	const rules = corrected.canonicalPackage.rules;
	assert.equal(rules.length, 78);
	assert.equal(corrected.canonicalPackage.sections.length, 51);
	assert.equal(corrected.canonicalPackage.definition.groups.length, 51);
	assert.deepEqual(rules.filter(row => row.metadata.points === 0).map(row => row.ruleKey).sort(),
		['1.2.confirmed-zero', '1.4.confirmed-zero', '2.2.confirmed-zero']);
	const awardRules = rules.filter(row => row.metadata.points !== 0);
	assert.deepEqual(new Map(awardRules.map(row => [row.ruleKey, row.metadata.points])),
		new Map(historical.rules.map(row => [row.ruleKey, row.points])));
	const base = awardRules.filter(row => row.metadata.scoring.allowedLanes.includes('base_activity'));
	const reviewedOnly = awardRules.filter(row => !base.includes(row) && row.metadata.scoring.allowedLanes.includes('reviewed_activity'));
	assert.equal(base.length, 12);
	assert.equal(reviewedOnly.length, 22);
	assert.equal(awardRules.length - base.length - reviewedOnly.length, 41);
	for (const key of ['2.3.social-survey', '3.1.university-or-higher', '3.1.faculty', '3.10.consultation-dialogue']) {
		assert.deepEqual(handbook.rules[key]?.rule.metadata.scoring.allowedLanes, ['base_activity', 'reviewed_activity']);
		assert.equal(handbook.rules[key]?.baseProjection, 'native_occurrence');
	}
	assert.equal(handbook.rules['2.2.course-feedback']?.baseProjection, 'semester_assessment');
	assert.deepEqual(handbook.rules['3.11.communications-author']?.rule.metadata.scoring.allowedLanes,
		['non_activity', 'reviewed_activity']);
	for (const key of ['3.8', '3.10', '4.5']) assert.equal(handbook.groups[key]?.occurrenceKind, 'round');
	assert.equal(handbook.groups['3.11']?.occurrenceKind, 'project');
	const edges = corrected.canonicalPackage.definition.relationships;
	assert.equal(edges.length, 17);
	// Pin the approved D4 pairs independently of the catalogue under test.
	const pairs = edges.filter(edge => edge.op === 'allow')
		.map(edge => [edge.sourceGroup, edge.targetGroup].sort().join('+')).sort();
	assert.deepEqual(pairs, [
		'1.6+5.2', '3.1+5.2', '3.6+5.2', '3.6+5.3', '3.1+3.2',
		'1.6+1.7', '3.1+3.14', '4.3+4.4', '3.14+3.8', '3.12+3.13', '5.1+5.6',
	].sort());
	assert.deepEqual(edges.filter(edge => edge.op === 'priority')
		.map(edge => `${edge.sourceGroup}>${edge.targetGroup}:${edge.scope}`).sort(), [
		'5.1>5.2:same_achievement', '5.8>5.11:same_semester',
		'5.9>5.11:same_semester', '5.10>5.11:same_semester',
	].sort());
	assert.ok(edges.some(edge => edge.op === 'review' && edge.sourceGroup === '6.5' && edge.targetGroup === '6.6'));
	assert.ok(edges.some(edge => edge.op === 'exclusive' && edge.sourceGroup === '5.4' && edge.targetGroup === '5.5'));
	assert.equal(handbook.compatibility.defaultOverlap, 'review');
});

test('v3 rule-bound academic, feedback, survey, representative-team and service evidence controls points', () => {
	const evaluate = (ruleKey: string, proof: FactValues, attestation = true, occurrenceId = 'event') => {
		const candidate = { id: ruleKey, ruleKey, occurrenceId, facts: proof, attestation };
		return validateDeclarativePolicyEntry(handbook, { kind: 'rule', ruleKey }, context(handbook, candidate));
	};
	assert.equal(evaluate('1.3.maintain-excellent', {}, false).status, 'unavailable');
	assert.equal(points(evaluate('1.3.maintain-excellent', {})), 5);
	assert.equal(evaluate('2.2.course-feedback', { 'academic.courseFeedbackRatio': '0.500001' }, false).status, 'unavailable');
	assert.equal(points(evaluate('2.2.course-feedback', { 'academic.courseFeedbackRatio': '0.500001' })), 5);
	assert.equal(evaluate('2.2.course-feedback', { 'academic.courseFeedbackRatio': '0.5' }).status, 'ineligible');
	assert.equal(evaluate('2.2.confirmed-zero', { 'academic.courseFeedbackRatio': '0.5' }).status, 'confirmed_zero');
	assert.equal(evaluate('2.3.social-survey', { 'participation.officialEligible': true }, false).status, 'unavailable');
	assert.equal(points(evaluate('2.3.social-survey', { 'participation.officialEligible': true })), 5);
	const competition = { 'participation.officialEligible': true, 'competition.firstRoundCompleted': true };
	assert.equal(points(evaluate('3.1.faculty', { ...competition, 'event.organizingLevel': 'faculty' })), 5);
	assert.equal(points(evaluate('3.1.university-or-higher', { ...competition, 'event.organizingLevel': 'university' })), 10);
	assert.equal(evaluate('3.1.university-or-higher', { ...competition, 'event.organizingLevel': 'faculty' }).status, 'ineligible');
	assert.equal(evaluate('3.1.faculty', { ...competition, 'event.organizingLevel': 'faculty', 'competition.firstRoundCompleted': false }).status, 'ineligible');
	const team = { 'team.representativeMember': true, 'competition.teamCount': 4 };
	assert.equal(points(evaluate('3.6.representative-team', { ...team, 'team.representativeLevel': 'university', 'event.organizingLevel': 'faculty' })), 15);
	assert.equal(evaluate('3.6.representative-team', { ...team, 'team.representativeLevel': 'faculty', 'event.organizingLevel': 'international' }).status, 'ineligible');
	assert.equal(evaluate('3.6.representative-team', { ...team, 'team.representativeLevel': 'university', 'competition.teamCount': 3 }).status, 'ineligible');
	assert.equal(evaluate('3.6.representative-team', { 'team.representativeLevel': 'university' }).status, 'unavailable');
	assert.deepEqual(['short', 'medium', 'long'].map(variant => points(evaluate('4.3.' + variant, {}))), [5, 10, 15]);
	assert.equal(handbook.groups['4.3']?.outcome, 'single');
	assert.equal(handbook.groups['3.1']?.outcome, 'single');
});

test('the attestation projection must match the exact rule, digest, lane, subject, semester and unit', () => {
	const ruleKey = '2.3.social-survey';
	const entry = { kind: 'rule', ruleKey } as const;
	const input = context(handbook, { id: 'survey', ruleKey, occurrenceId: 'survey-round',
		facts: { 'participation.officialEligible': true }, attestation: true });
	for (const patch of [
		{ ruleKey: 'other' }, { packageDigest: '0'.repeat(64) }, { subjectRef: 'other' }, { semesterId: '2' },
		{ lane: 'non_activity' as const }, { unit: { kind: 'semester' as const } },
	]) {
		assert.deepEqual(validateDeclarativePolicyEntry(handbook, entry, { ...input, attestation: { ...input.attestation!, ...patch } }),
			{ status: 'unavailable', code: 'FACT_AUTHORITY_INVALID', group: '2.3' });
	}
	assert.equal(validateDeclarativePolicyEntry(handbook, entry, {
		...input, attestation: { ...input.attestation!, eligible: false },
	}).status, 'ineligible');
	assert.equal(validateDeclarativePolicyEntry(handbook, entry, {
		...input, facts: {},
	}).status, 'unavailable');
	assert.equal(validateDeclarativePolicyEntry(handbook, entry, {
		...input, unit: { kind: 'semester' },
	}).status, 'invalid');
	assert.equal(validateDeclarativePolicyEntry(handbook, { ...entry, points: 6 }, input).status, 'invalid');
});

test('native Base official eligibility is independent of the retained Reviewed Activity lane', () => {
	for (const [ruleKey, proof] of [
		['2.3.social-survey', {}], ['3.10.consultation-dialogue', {}],
		['3.1.faculty', { 'competition.firstRoundCompleted': true, 'event.organizingLevel': 'faculty' }],
	] as const) {
		const entry = { kind: 'rule', ruleKey } as const;
		const base = context(handbook, { id: ruleKey, ruleKey, occurrenceId: 'event', facts: proof, attestation: true });
		assert.equal(validateDeclarativePolicyEntry(handbook, entry, base).status, 'unavailable');
		const reviewed = { ...base, lane: 'reviewed_activity' as const,
			attestation: { ...base.attestation!, lane: 'reviewed_activity' as const } };
		assert.equal(validateDeclarativePolicyEntry(handbook, entry, reviewed).status, 'eligible');
	}
});

test('malformed and ambiguous input is rejected before policy interpretation', () => {
	for (const raw of ['{', '{"a":1,}', '{"a":true} {}', '{"a":5.0000000000000001}', '{"a":1e-9999}',
		'{"a":9007199254740993}', '{"a":"\\ud800"}', '\ufeff{}', '{"x":1,"\\u0078":2}', '{"é":1,"e\\u0301":2}']) {
		expectIssues(Buffer.from(raw), 'INVALID_DOCUMENT');
	}
	expectIssues(Buffer.from([0xc0, 0xaf]), 'INVALID_DOCUMENT');
	expectIssues(new Uint8Array(1024 * 1024 + 1), 'INVALID_DOCUMENT');
	const duplicate = expectIssues(Buffer.from('{"outer":{"x":1,"x":2}}'), 'INVALID_DOCUMENT', '/outer/x');
	assert.equal(duplicate[0].offset, 16);
	expectIssues(Buffer.from('null'), 'SCHEMA_VIOLATION', '');
	expectIssues(Buffer.from('{"constructor":[],"__proto__":[]}'), 'SCHEMA_VIOLATION', '/constructor');
	const unknown = { ...packageFor('A'), approval: true };
	expectIssues(unknown, 'SCHEMA_VIOLATION', '/approval');
	const dynamic = packageFor('C');
	dynamic.definition.id = 'constructor';
	assert.equal(compiled(dynamic).policyKey, 'constructor');
});

function permute(value: unknown): unknown {
	if (Array.isArray(value)) return [...value].reverse().map(permute);
	if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).reverse()
		.map(([key, item]) => [key, permute(item)]));
	return value;
}

test('canonical defaults, NFC, exact bytes and semantic order are stable across equivalent inputs', () => {
	const original = packageFor('A');
	original.definition.source.note = 'café / 😀 \n';
	const wanted = compiled(original);
	const equivalent = permute(wanted.canonicalPackage) as DeclarativePolicyPackage;
	equivalent.definition.source.note = original.definition.source.note.normalize('NFD');
	for (const relation of equivalent.definition.relationships) {
		if (relation.op === 'priority') continue;
		[relation.sourceGroup, relation.targetGroup] = [relation.targetGroup, relation.sourceGroup];
	}
	const serialized = JSON.stringify(equivalent, null, 2).replace(/"points": 10\b/, '"points": 1e1');
	const actual = expectValid(compileTrainingPolicy(Buffer.from(serialized)));
	assert.deepEqual(actual.canonicalBytes, wanted.canonicalBytes);
	assert.equal(actual.digest, wanted.digest);
	assert.equal(actual.digest, createHash('sha256').update(actual.canonicalBytes).digest('hex'));
	assert.equal(expectValid(compileTrainingPolicy(actual.canonicalBytes)).digest, actual.digest);
	assert.match(Buffer.from(actual.canonicalBytes).toString(), /café \/ 😀 \\n/);
	assert.equal(actual.canonicalization, 'training-policy-c14n-1');
	assert.ok(Object.isFrozen(actual.canonicalPackage.definition.categories));
	assert.ok(Object.isFrozen(actual.interpretation.rules));
	assert.equal(actual.interpretation.rules.constructor, undefined);
	const bytes = actual.canonicalBytes;
	bytes[0] = 0;
	assert.equal(actual.canonicalBytes[0], 123);
	equivalent.definition.source.note = 'different provenance';
	assert.notEqual(compiled(equivalent).digest, wanted.digest);
	equivalent.definition.source.note = original.definition.source.note;
	equivalent.definition.categories.find(row => row.cap !== null)!.cap! += 1;
	assert.notEqual(compiled(equivalent).digest, wanted.digest);
	const permutedHandbook = permute(corrected.canonicalPackage) as DeclarativePolicyPackage;
	for (const relation of permutedHandbook.definition.relationships) {
		if (relation.op !== 'priority') [relation.sourceGroup, relation.targetGroup] = [relation.targetGroup, relation.sourceGroup];
	}
	const symmetric = compiled(permutedHandbook);
	assert.equal(symmetric.digest, corrected.digest);
	const priority = permutedHandbook.definition.relationships.find(relation => relation.sourceGroup === '5.1' && relation.op === 'priority')!;
	[priority.sourceGroup, priority.targetGroup] = [priority.targetGroup, priority.sourceGroup];
	assert.notEqual(compiled(permutedHandbook).digest, corrected.digest);
});

test('diagnostics retain canonical paths across unordered permutations', () => {
	const value = packageFor('B');
	value.sections[0].category = 20000;
	value.rules[0].metadata.scoring.allOf = [{ fact: 'unregistered.example', op: 'eq', value: true }];
	value.definition.localization.pop();
	const before = expectIssues(value, 'INVALID_PREDICATE');
	assert.deepEqual(expectIssues(permute(value) as object, 'LOCALIZATION_INCOMPLETE'), before);
	const malformed = { ...value, unexpected: true };
	assert.deepEqual(expectIssues(permute(malformed) as object, 'SCHEMA_VIOLATION'), expectIssues(malformed, 'SCHEMA_VIOLATION'));
});

test('type, domain, subject and logically contradictory predicate checks reject invalid rules', () => {
	const cases: [PolicyPredicate, PolicyValidationCode][] = [
		[{ fact: 'participation.officialEligible', op: 'in', value: ['true'] }, 'INVALID_PREDICATE'],
		[{ fact: 'academic.gpa', op: 'lt', value: '-0.1' }, 'INVALID_PREDICATE'],
		[{ fact: 'academic.gpa', op: 'gt', value: '9.999999' }, 'INVALID_PREDICATE'],
	];
	for (const [predicate, wanted] of cases) {
		const value = packageFor('A');
		value.rules[2].metadata.scoring.allOf = [predicate];
		expectIssues(value, wanted);
	}
	const value = packageFor('B');
	value.rules[3].metadata.scoring.allOf = [{ fact: 'competition.teamCount', op: 'eq', value: 4 }];
	expectIssues(value, 'INVALID_PREDICATE');
	delete value.rules[3].metadata.scoring.allOf;
	const feedback = value.rules.find(rule => rule.ruleKey === 'feedback.high')!.metadata.scoring;
	feedback.allOf = [
		{ fact: 'academic.courseFeedbackRatio', op: 'gt', value: '0.8' },
		{ fact: 'academic.courseFeedbackRatio', op: 'lt', value: '0.800001' },
	];
	expectIssues(value, 'CONTRADICTORY_OUTCOMES');
	assert.equal(evaluatePolicyPredicates([
		{ fact: 'competition.teamCount', op: 'gte', value: 4 },
		{ fact: 'team.representativeMember', op: 'eq', value: true },
	], facts({ 'team.representativeMember': false })), 'false');
});

test('rejects missing bilingual labels, inconsistent identifiers, units and unsupported projections', () => {
	const missing = packageFor('B');
	(missing.definition.localization[0] as Partial<typeof missing.definition.localization[0]>).vi = undefined;
	expectIssues(missing, 'LOCALIZATION_INCOMPLETE');
	const mismatched = packageFor('B');
	mismatched.rules[0].metadata.id = 'other';
	expectIssues(mismatched, 'INVALID_REFERENCE');
	const unsafelyBound = packageFor('B');
	unsafelyBound.definition.effectiveFromSemesterId = '2147483648';
	expectIssues(unsafelyBound, 'INVALID_REFERENCE', '/definition/effectiveFromSemesterId');
	unsafelyBound.definition.effectiveFromSemesterId = '01';
	expectIssues(unsafelyBound, 'SCHEMA_VIOLATION', '/definition/effectiveFromSemesterId');
	const incompatible = packageFor('B');
	const measurement = incompatible.definition.groups.find(group => group.assessment?.measurement)?.assessment?.measurement;
	assert.ok(measurement);
	measurement.unit = 'grade_delta';
	expectIssues(incompatible, 'INVALID_MEASUREMENT');
	const illegalBase = packageFor('B');
	illegalBase.rules.find(rule => rule.ruleKey === 'feedback.high')!.metadata.scoring.allowedLanes.push('base_activity');
	expectIssues(illegalBase, 'INCOMPATIBLE_GROUP');
	const unsupported = compileTrainingPolicy(Buffer.from('{}'), 'other-schema');
	assert.deepEqual(unsupported.status === 'invalid' && unsupported.issues.map(issue => issue.code), ['UNSUPPORTED_PROFILE']);
});

test('bounds, configuration and aggregate grade comparisons retain exact numeric semantics', () => {
	const { interpretation: policy } = compiled(packageFor('C'));
	assert.deepEqual(boundDeclarativePolicyCategories(policy, new Map([[99, 1n]])),
		{ status: 'invalid', category: 99, code: 'INVALID_REFERENCE' });
	assert.deepEqual(boundDeclarativePolicyCategories(policy, new Map([[70, 1n]])),
		{ status: 'invalid', category: 70, code: 'INVALID_AMOUNT' });
	const capped = boundDeclarativePolicyCategories(policy, new Map([[30, 100n], [10, 25n]]));
	assert.equal(capped.status, 'bounded');
	assert.equal(capped.total, 60);
	assert.ok(capped.semesterCapExcess > 0n);
	const fraction = { numerator: 44999999n, denominator: 1000000n };
	assert.deepEqual(classifyDeclarativePolicyScore(policy, fraction, {}), { total: fraction, status: 'classified', gradeKey: 'developing' });
	assert.deepEqual(classifyDeclarativePolicyScore(policy, 45, {}), { status: 'classified', total: 45, gradeKey: 'high' });
	assert.deepEqual(classifyDeclarativePolicyScore(handbook, 99, { ...ordinary, ...facts({ 'assessment.discipline': 'warning' }) }),
		{ status: 'classified', total: 99, gradeKey: 'average' });
	assert.deepEqual(classifyDeclarativePolicyScore(handbook, 10, { ...ordinary, ...facts({ 'assessment.suspended': true }) }),
		{ status: 'not_assessed', total: null });
	assert.deepEqual(classifyDeclarativePolicyScore(handbook, 10, { ...ordinary, ...facts({ 'assessment.specialStatus': 'temporary_leave' }) }),
		{ status: 'classified', total: 50, gradeKey: 'average' });
	assert.equal(classifyDeclarativePolicyScore(handbook, 90, {}).status, 'incomplete');
});

test('contradictory classification configuration and out-of-range grades fail compilation', () => {
	const value = packageFor('A');
	const assessment = value.definition.assessment;
	const original = assessment.gradeBands[1].minimumInclusive;
	assessment.gradeBands[1].minimumInclusive = assessment.gradeBands[0].minimumInclusive;
	expectIssues(value, 'CONTRADICTORY_OUTCOMES');
	assessment.gradeBands[1].minimumInclusive = original;
	assessment.ceilings[0].gradeKey = 'missing';
	expectIssues(value, 'INVALID_REFERENCE');
	assessment.ceilings[0].gradeKey = 'fairly_good';
	assessment.exceptions.push({ ...assessment.exceptions[0], key: 'conflicting-exception', points: 80 });
	expectIssues(value, 'CONTRADICTORY_OUTCOMES');
});

test('measurement gaps, coverage and explicit zero remain distinct', () => {
	const value = packageFor('B');
	const zero = value.rules.find(rule => rule.ruleKey === 'feedback.zero')!;
	const group = value.definition.groups.find(row => row.key === zero.metadata.scoring.group)!;
	group.assessment!.required = true;
	zero.metadata.scoring.measurement!.upper = '0.79';
	const { interpretation: policy } = compiled(value);
	const input = context(policy, { id: 'feedback', ruleKey: zero.ruleKey, occurrenceId: null, facts: {} });
	const entry = { kind: 'measurement', group: group.key } as const;
	const gap = validateDeclarativePolicyEntry(policy, entry, { ...input, facts: facts({ 'academic.courseFeedbackRatio': '0.799999' }) });
	assert.deepEqual(gap, { status: 'unavailable', group: group.key, code: 'MEASUREMENT_GAP' });
	assert.equal(evaluateDeclarativeAssessmentCoverage(policy, group.key, {}, gap).status, 'incomplete');
	const known = facts({ 'academic.courseFeedbackRatio': '0.78' });
	const actual = validateDeclarativePolicyEntry(policy, entry, { ...input, facts: known });
	assert.equal(actual.status, 'confirmed_zero');
	assert.deepEqual(evaluateDeclarativeAssessmentCoverage(policy, group.key, known, actual), { status: 'assessed', points: 0 });
	const absent: ScopedPolicyFacts = { 'academic.courseFeedbackRatio': { status: 'non_applicable' } };
	assert.equal(validateDeclarativePolicyEntry(policy, entry, { ...input, facts: absent }).status, 'not_applicable');
	assert.equal(evaluateDeclarativeAssessmentCoverage(policy, group.key, absent).status, 'not_applicable');
	assert.equal(validateDeclarativePolicyEntry(policy, { kind: 'assessment_zero', group: group.key }, input).status, 'invalid');
	const invalidBand = packageFor('B');
	invalidBand.rules.find(rule => rule.ruleKey === 'feedback.zero')!.metadata.scoring.measurement!.upper = '0.790';
	expectIssues(invalidBand, 'INVALID_MEASUREMENT');
});

test('an applicable non-measurement assessment needs an authorized zero fact to satisfy coverage', () => {
	const value = packageFor('C');
	const group = value.definition.groups.find(row => row.key === value.rules.find(rule => rule.ruleKey === 'learning.award')!.metadata.scoring.group)!;
	group.assessment = { required: true, confirmation: 'allow_attested_zero',
		appliesWhen: [{ fact: 'assessment.obligationApplies', op: 'eq', value: true }] };
	const { interpretation: policy } = compiled(value);
	const input = context(policy, { id: 'learning', ruleKey: 'learning.award', occurrenceId: null, facts: {} });
	const entry = { kind: 'assessment_zero', group: group.key } as const;
	const applicable = facts({ 'assessment.obligationApplies': true });
	assert.equal(validateDeclarativePolicyEntry(policy, entry, { ...input, facts: applicable }).status, 'unavailable');
	const excluded = facts({ 'assessment.obligationApplies': false });
	assert.equal(validateDeclarativePolicyEntry(policy, entry, { ...input, facts: excluded }).status, 'not_applicable');
	const verified = { ...applicable, ...facts({ 'assessment.zeroVerified': true }) };
	const result = validateDeclarativePolicyEntry(policy, entry, { ...input, facts: verified });
	assert.equal(result.status, 'confirmed_zero');
	assert.deepEqual(evaluateDeclarativeAssessmentCoverage(policy, group.key, verified, result), { status: 'assessed', points: 0 });
});

test('relationship index rejects ambiguous scopes, cycles and membership-pruning endpoints', () => {
	const allowed = packageFor('A');
	const relationship = allowed.definition.relationships[0];
	allowed.definition.relationships.push({ ...relationship, op: 'allow' });
	expectIssues(allowed, 'CONTRADICTORY_RELATION');
	const limited = packageFor('A');
	const endpoint = limited.definition.groups.find(group => group.key === '5.2')!;
	endpoint.limits = { maxOccurrences: 1 };
	expectIssues(limited, 'UNSUPPORTED_RELATION_SCOPE');
	endpoint.limits = { maxPoints: 5 };
	const member = limited.rules.find(rule => rule.metadata.scoring.group === '5.2')!;
	member.metadata.scoring.limits = { maxOccurrences: 2 };
	expectIssues(limited, 'UNSUPPORTED_RELATION_SCOPE');
	member.metadata.scoring.limits = { maxPoints: 2 };
	const { interpretation: policy } = compiled(limited);
	assert.ok(policy.compatibility.directedOrder.indexOf('5.1') < policy.compatibility.directedOrder.indexOf('5.2'));
	assert.equal(policy.compatibility.byGroup['5.2']?.[0].op, 'priority');
	limited.definition.relationships[0].scope = 'same_activity';
	expectIssues(limited, 'UNSUPPORTED_RELATION_SCOPE');
});

test('N10 compiler leaves historical fingerprints and adapters intact', () => {
	const archived = trainingPolicySeed();
	const oldDigest = '0bbda1fa35b9a59175ce2dc4112bfb95327b0b301683db5b002113c4bc67b944';
	assert.equal(metadataFingerprint(archived), oldDigest);
	assert.equal(loadTrainingPolicy(policyKey, interpretationRevision, archived)?.rules.size, 74);
	assert.equal(loadTrainingPolicy(policyKey, distinctEntitlementRevision, archived)?.rules.size, 74);
	const migration = readFileSync(new URL('../../../../src/db/migrations/037_handbook_training_policy.sql', import.meta.url), 'utf8');
	const historical = JSON.parse(migration.split('$handbook$')[1]);
	assert.equal(metadataFingerprint(historical), '7b7d4605cc0034b307c97149a0405d8c93c3c6a77b5c2e1c1ef5290b584bdb68');
	assert.equal(loadTrainingPolicy(handbookPolicyKey, configuredPolicyRevision, historical)?.rules.size, 75);
	assert.equal(loadTrainingPolicy(corrected.policyKey, corrected.evaluator, historical), undefined);
});
