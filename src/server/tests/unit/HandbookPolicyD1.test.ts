import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { declarativeRecognitionRules } from '../../src/services/RecognitionApproval.ts';
import { compileTrainingPolicy } from '../../src/services/TrainingPolicyCompiler.ts';
import { boundDeclarativePolicyCategories, selectBand, validateDeclarativePolicyEntry, type PolicyUnit } from '../../src/services/TrainingPolicyDeclarativeEvaluation.ts';
import { resolveTrainingPolicyEntitlements, type PolicyEntitlementCandidate } from '../../src/services/TrainingPolicyEntitlement.ts';
import { courseFeedbackFacts, type ScopedPolicyFacts } from '../../src/services/TrainingPolicyFacts.ts';
import { policyProofContext, policyProofFactControls, workflowProofPredicates, type PolicyProof } from '../../src/services/TrainingEvidenceProof.ts';
import { reviewedOccurrenceRef } from '../../src/services/TrainingPolicyOccurrence.ts';

const compile = (path: string) => {
	const result = compileTrainingPolicy(readFileSync(new URL(path, import.meta.url)));
	assert.equal(result.status, 'valid', JSON.stringify(result.status === 'invalid' ? result.issues : []));
	return result;
};
const candidate = compile('../../../db/datasets/handbook-policy-d1.json');
const original = compile('../fixtures/handbook-v3-a1.json');
const { interpretation: policy, canonicalPackage: catalogue } = candidate;

// Transcribed from the original R1CD CSV using the D1 owner's 25 sections.
const recognitionIds = `
1.5.research-author 1.6.first-round 1.7.organizer 1.7.collaborator 1.9.seminar
2.3.social-survey
3.1.university-or-higher 3.1.faculty 3.2.health-title 3.6.representative-team
3.8.admission-career-fair 3.10.consultation-dialogue 3.11.communications-author
3.12.selected-delegate 3.13.self-applied-delegate
3.14.organizer-university 3.14.collaborator-university 3.14.organizer-class-faculty 3.14.collaborator-faculty
4.2.blood-donation 4.3.short 4.3.medium 4.3.long
4.4.organizer-university 4.4.collaborator-university 4.4.organizer-class-faculty 4.4.collaborator-faculty
4.5.donation-drive 4.6.public-education
5.1.international-medal 5.1.national-medal 5.1.vnu-provincial-commendation
5.1.association-commendation 5.1.rector-merit 5.1.association-local-merit
5.2.highest-prize 5.2.other-prize 5.3.team-or-award 5.4.international-paper 5.5.domestic-paper 5.6.external-award
`.trim().split(/\s+/).sort();
const teamOrAward = '5.3.team-or-award';
const student = { studentId: 'S', semesterId: '20261', inventoryComplete: true };
const verified = <T>(value: T) => ({ status: 'verified' as const, value });
const official = { 'participation.officialEligible': verified(true) };

function proof(ruleKey: string, lane: PolicyProof['lane'], facts: ScopedPolicyFacts, occurrenceRef = 'occurrence-1'): PolicyProof {
	const group = policy.rules[ruleKey]!.group;
	const unit: PolicyUnit = group.scope === 'semester' ? { kind: 'semester' } :
		{ kind: 'occurrence', occurrenceKind: group.occurrenceKind!, occurrenceRef };
	return {
		version: 1, ruleKey, packageDigest: candidate.digest, populationRef: candidate.scope.populationRef,
		studentId: student.studentId, semesterId: student.semesterId, lane, unit, facts, eligible: true,
		activityId: lane === 'recognition' ? null : 'ACT',
		source: { kind: 'manager_review', evidenceId: 'fixture', revision: '1' },
		review: { id: 'review', revision: 1, reviewer: 'manager', authority: 'manager_review' },
	};
}
const evaluate = (p: PolicyProof, participation: ScopedPolicyFacts = {}) => validateDeclarativePolicyEntry(
	policy, { kind: 'rule', ruleKey: p.ruleKey }, policyProofContext(p, participation),
);

test('D1 preserves the Handbook inventory and canonical semantics with the independent Recognition allowlist', () => {
	assert.equal(candidate.digest, 'd8d454abe66eca7b6bea732636618839eee194c0336006e53361a86a43c0b261');
	assert.equal(createHash('sha256').update(candidate.canonicalBytes).digest('hex'), candidate.digest);
	const reordered = { rules: [...catalogue.rules].reverse(), sections: [...catalogue.sections].reverse(), definition: catalogue.definition };
	const roundTrip = compileTrainingPolicy(Buffer.from(JSON.stringify(reordered)));
	assert.equal(roundTrip.status, 'valid');
	assert.deepEqual(roundTrip.canonicalBytes, candidate.canonicalBytes);
	assert.equal(original.digest, '703bd2e750231db3ae308d5fa367b8fd39f5c9706626cb278bbb3dadff04b8ef');
	assert.deepEqual(candidate.scope, { effectiveFromSemesterId: '20201', populationRef: 'standard-full-time' });

	const { definition: { id, source, effectiveFromSemesterId, groups, localization, ...definition }, sections, rules } = catalogue;
	const originalDefinition = original.canonicalPackage.definition;
	assert.deepEqual(structuredClone({ ...definition, id, source, effectiveFromSemesterId, groups, localization }), structuredClone({
		...originalDefinition, id, source, effectiveFromSemesterId,
		groups: originalDefinition.groups.map(group => group.key === '5.3' ?
			{ ...group, scope: 'occurrence', occurrenceKind: 'reviewed_occurrence' } : group),
		localization: originalDefinition.localization.map(item => item.kind === 'rule' && item.key === '4.2.blood-donation' ?
			{ ...item, vi: { ...item.vi, description: 'Mỗi lần hiến máu thành công phải có chứng nhận hợp lệ. Điểm cơ bản yêu cầu xác nhận tham gia hoạt động chính thức. Công nhận hiến máu bên ngoài dựa trên chứng nhận hợp lệ.' } } : item),
	}));
	assert.equal(definition.relationships.length, 17);
	assert.deepEqual(sections, original.canonicalPackage.sections);
	const business = rules.filter(rule => rule.metadata.points !== 0);
	const base = business.filter(rule => rule.metadata.scoring.allowedLanes.includes('base_activity'));
	const reviewed = business.filter(rule => !base.includes(rule) && rule.metadata.scoring.allowedLanes.includes('reviewed_activity'));
	const nonActivity = business.filter(rule => !base.includes(rule) && !reviewed.includes(rule) &&
		rule.metadata.scoring.allowedLanes.includes('non_activity'));
	assert.deepEqual([rules.length, business.length, base.length, reviewed.length, nonActivity.length], [78, 75, 12, 22, 41]);
	assert.deepEqual(rules.filter(rule => rule.metadata.scoring.allowedLanes.includes('recognition')).map(rule => rule.ruleKey).sort(), recognitionIds);
	assert.equal(recognitionIds.length, 41);
	assert.equal(new Set(recognitionIds.map(key => key.split('.').slice(0, 2).join('.'))).size, 25);

	const restoredRules = rules.map(rule => {
		const originalRule = original.interpretation.rules[rule.ruleKey]!.rule;
		const current = rule.metadata.scoring;
		const before = originalRule.metadata.scoring;
		const { allowedLanes, allOf, baseEligibility, ...scoring } = current;
		const expectedLanes = before.allowedLanes.filter(lane => lane !== 'non_activity' || rule.ruleKey !== '2.2.course-feedback');
		assert.deepEqual(allowedLanes.filter(lane => lane !== 'recognition'), expectedLanes);
		const moved = recognitionIds.includes(rule.ruleKey) && before.allOf?.some(p => p.fact === 'participation.officialEligible');
		assert.equal(baseEligibility, moved ? 'official_activity' : before.baseEligibility);
		const expectedFacts = moved ? before.allOf?.filter(p => p.fact !== 'participation.officialEligible') : before.allOf;
		assert.deepEqual(allOf ?? [], expectedFacts ?? []);
		return { ...rule, metadata: { ...rule.metadata, scoring: {
			...scoring, allowedLanes: before.allowedLanes,
			...(before.allOf !== undefined && { allOf: before.allOf }),
			...(before.baseEligibility && { baseEligibility: before.baseEligibility }),
		} } };
	});
	assert.deepEqual(structuredClone(restoredRules), structuredClone(original.canonicalPackage.rules));
});

test('D1 offers all 41 permitted Recognition choices with verifiable facts', () => {
	const choices = declarativeRecognitionRules(candidate);
	assert.deepEqual(choices.map(choice => choice.rule.ruleKey).sort(), recognitionIds);

	for (const { rule } of choices) {
		const predicates = [...rule.metadata.scoring.allOf ?? [], ...workflowProofPredicates(rule.ruleKey, 'recognition')];
		const facts = Object.fromEntries(predicates.map(({ fact, value }) =>
			[fact, verified(Array.isArray(value) ? value[0] : value)]));
		assert.deepEqual(new Set(policyProofFactControls(rule, 'recognition').map(control => control.id)), new Set(Object.keys(facts)));
		const result = evaluate(proof(rule.ruleKey, 'recognition', facts));
		assert.equal(result.status, 'eligible', rule.ruleKey);
		assert.equal(result.points, rule.metadata.points, rule.ruleKey);
	}
	assert.equal(evaluate(proof('3.9.university-history', 'recognition', {})).status, 'invalid');

	const donation = { 'donation.successful': verified(true), 'donation.certificateVerified': verified(true) };
	assert.equal(evaluate(proof('4.2.blood-donation', 'recognition', donation)).status, 'eligible');
	assert.equal(evaluate(proof('4.2.blood-donation', 'recognition', {
		...donation, 'donation.certificateVerified': verified(false),
	})).status, 'ineligible');
	assert.equal(evaluate(proof('4.2.blood-donation', 'base_activity', donation)).status, 'unavailable');
	assert.equal(evaluate(proof('4.2.blood-donation', 'base_activity', donation), official).status, 'eligible');
	assert.equal(evaluate(proof('1.7.organizer', 'recognition', {
		'participation.activityRole': verified('collaborator'), 'event.organizingLevel': verified('faculty'),
	})).status, 'ineligible');
	assert.equal(evaluate(proof('3.11.communications-author', 'recognition', {
		'media.authorOrCoauthor': verified(true), 'media.officialPublication': verified(false),
	})).status, 'ineligible');
	assert.equal(evaluate(proof('3.6.representative-team', 'recognition', {
		'team.representativeMember': verified(true), 'team.representativeLevel': verified('faculty'), 'competition.teamCount': verified(4),
	})).status, 'ineligible');
});

test('D1 arbitrates Recognition, Base, and Additional Awards on the same competition', () => {
	const facts: ScopedPolicyFacts = { 'competition.qualifyingType': verified(true),
		'competition.firstRoundCompleted': verified(true), 'event.organizingLevel': verified('university') };
	const entry = (id: string, lane: PolicyProof['lane'], ref?: string) => {
		const reviewed = proof('3.1.university-or-higher', lane, facts, ref);
		return { id, sourceRef: id, sourceRevision: '1', ruleKey: reviewed.ruleKey, activityId: reviewed.activityId,
			context: policyProofContext(reviewed, lane === 'recognition' ? {} : official) };
	};
	const recognition = entry('recognition', 'recognition');
	const base = entry('base', 'base_activity');
	const reviewed = entry('additional', 'reviewed_activity');
	for (const item of [recognition, base, reviewed]) {
		assert.equal(resolveTrainingPolicyEntitlements(policy, student, [item]).outcomes[0].points, 10);
	}
	const overlap = resolveTrainingPolicyEntitlements(policy, student, [recognition, base, reviewed]);
	assert.deepEqual(overlap.outcomes.map(row => row.state), ['held', 'held', 'held']);
	assert.deepEqual(resolveTrainingPolicyEntitlements(policy, student, [reviewed, base, recognition]), overlap);
	assert.deepEqual(resolveTrainingPolicyEntitlements(policy, student, [base, entry('recognition', 'recognition', 'other')])
		.outcomes.map(row => row.points), [10, 10]);
});

test('D1 5.3 credits each verified achievement once across lanes and preserves the 3.6 allowance and caps', () => {
	const firstRef = reviewedOccurrenceRef('Academic contest: city round 2026')!;
	const sameRef = reviewedOccurrenceRef('  ACADEMIC contest: CITY round 2026  ')!;
	assert.equal(sameRef, firstRef);
	const entry = (id: string, reviewed: PolicyProof): PolicyEntitlementCandidate => ({
		id, sourceRef: id, sourceRevision: '1', ruleKey: reviewed.ruleKey, activityId: reviewed.activityId,
		achievementRef: reviewed.achievementRef, context: policyProofContext(reviewed),
	});
	const award = (id: string, lane: PolicyProof['lane'], ref: string) =>
		entry(id, { ...proof(teamOrAward, lane, {}, ref), activityId: null, achievementRef: ref });
	const first = award('first', 'recognition', firstRef);
	const resolve = (...items: PolicyEntitlementCandidate[]) => resolveTrainingPolicyEntitlements(policy, student, items);
	assert.equal(policy.rules[teamOrAward]?.rule.metadata.sourceFrequency, 'Unspecified');
	const unverified = proof(teamOrAward, 'recognition', {}, firstRef);
	assert.equal(evaluate({ ...unverified, eligible: false }).status, 'ineligible');
	assert.equal(evaluate({ ...unverified, unit: { kind: 'semester' } }).status, 'invalid');
	assert.deepEqual(resolve(first).outcomes.map(row => row.points), [15]);
	assert.deepEqual(resolve(first, { ...first, id: 'replay' }).outcomes.map(row => row.state), ['effective', 'duplicate']);
	for (const lane of ['recognition', 'non_activity'] as const) {
		const overlap = resolve(first, award('repeat', lane, sameRef));
		assert.deepEqual(overlap.outcomes.map(row => row.reason), ['SINGLE_VARIANT_CONFLICT', 'SINGLE_VARIANT_CONFLICT']);
		assert.equal(overlap.subtotals.get(5), undefined);
	}

	const second = award('second', 'non_activity', reviewedOccurrenceRef('Academic contest: city round 2027')!);
	const third = award('third', 'recognition', reviewedOccurrenceRef('Research award: city round 2026')!);
	const independent = resolve(first, second, third);
	assert.deepEqual(independent.outcomes.map(row => row.points), [15, 15, 15]);
	assert.equal(independent.subtotals.get(5), 45n);
	const bounded = boundDeclarativePolicyCategories(policy, independent.subtotals);
	assert.equal(bounded.status, 'bounded');
	assert.deepEqual(bounded.categories.find(row => row.category === 5), { category: 5, cap: 30, raw: 45n, effective: 30n });

	const team = proof('3.6.representative-team', 'recognition', {
		'team.representativeMember': verified(true), 'team.representativeLevel': verified('university'),
		'competition.teamCount': verified(4),
	}, 'verified-competition');
	const paired = resolve(first, entry('team', { ...team, achievementRef: firstRef }));
	assert.deepEqual(paired.outcomes.map(row => row.points), [15, 15]);
	assert.equal(paired.subtotals.get(3), 15n);
	assert.equal(paired.subtotals.get(5), 15n);
	assert.deepEqual(resolve(first, entry('team', team)).outcomes.map(row => row.reason), ['OVERLAP_REVIEW', 'OVERLAP_REVIEW']);
});

test('D1 selects verified zero or +5 for one Activity-backed 2.2 semester entitlement', () => {
	const assessment = (completed: number) => {
		const facts = { 'academic.registeredCourses': verified(6), 'academic.completedCourseFeedback': verified(completed),
			'academic.finalYear': verified(false) };
		const band = selectBand(policy, '2.2', courseFeedbackFacts(facts));
		assert.ok('capability' in band);
		return proof(band.capability.rule.ruleKey, 'base_activity', facts);
	};
	const zero = evaluate(assessment(3), official);
	assert.equal(zero.status, 'confirmed_zero');
	assert.equal(zero.points, 0);
	const positive = assessment(4);
	const result = evaluate(positive, official);
	assert.equal(result.status, 'eligible');
	assert.equal(result.points, 5);
	assert.equal(evaluate(positive).status, 'unavailable');
	assert.equal(evaluate({ ...positive, lane: 'non_activity' }).status, 'invalid');
	const items = [positive, { ...positive, activityId: 'OTHER' }].map((item, index) => ({
		id: String(index), sourceRef: item.activityId!, sourceRevision: '1', ruleKey: item.ruleKey, activityId: item.activityId,
		context: policyProofContext(item, official),
	}));
	assert.deepEqual(resolveTrainingPolicyEntitlements(policy, student, items).outcomes.map(row => row.state), ['held', 'held']);
});
