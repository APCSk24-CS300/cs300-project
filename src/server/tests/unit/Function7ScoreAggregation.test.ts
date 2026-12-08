import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateStudentTrainingScores, type ScoreCriterion, type ScoreEvidence } from '../../src/services/StudentTrainingScoreService.ts';

const current = '20261';
const later = '20262';
const occurredAt = '2026-12-01T03:00:00Z';
const criterion = (criterionId: string, maximum: string | null, semester = current, fixedPoints = '18.50'): ScoreCriterion => ({
	criterionId, code: criterionId, label: criterionId,
	policy: { versionId: `POL-${semester}-${criterionId}`, maximum, fixedPoints },
});
const activity = (id: string, change: Partial<ScoreEvidence> = {}): ScoreEvidence => ({
	contributionId: id, criterionId: '1', semesterId: current, policyVersionId: 'POL-20261-1',
	occurredAt, amount: '19.75',
	appliedAdjustments: [{ adjustmentId: `adj-${id}`, appliedAt: occurredAt, signedChange: '1.25' }],
	source: { type: 'activity_participation', activityId: id, scoringSemesterId: current, participation: 'verified', independent: 'none' },
	...change,
});
const event = (id: string, amount: string, criterionId = '2', [beforeCount, afterCount] = [0, 1]): ScoreEvidence => ({
	contributionId: id, criterionId, semesterId: current, policyVersionId: `POL-20261-${criterionId}`,
	occurredAt, amount, appliedAdjustments: [],
	source: { type: 'non_activity', eventId: id, beforeCount, afterCount, committed: true },
});
const recognition: ScoreEvidence = {
	contributionId: 'recognition', criterionId: '1', semesterId: current, policyVersionId: 'POL-20261-1',
	occurredAt, amount: '29.50', appliedAdjustments: [],
	source: { type: 'recognition', recognitionId: 'rec-1', targetSemesterId: current, approval: 'approved', approvedBase: '29.50' },
};

test('caps signed criteria before the semester bound and retains full values at exact precision', () => {
	const contributions = [
		activity('activity'), recognition, event('deduction', '-18.50', '1', [4, 3]),
		event('small', '0.10'), event('credit', '0.20', '2', [1, 3]),
	];
	const result = calculateStudentTrainingScores('student-1', current, [
		criterion('1', '25'), criterion('2', '20', current, '0.10'),
	], contributions);
	assert.equal(result.state, 'authoritative');
	assert.equal(result.total, '25.30');
	assert.deepEqual(result.criteria.map(row => row.subtotal), ['25.00', '0.30']);
	const activityRow = result.criteria[0].contributions.find(row => row.sourceRef === 'activity');
	assert.equal(activityRow?.amount, '19.75');
	assert.equal(activityRow?.policyVersionId, 'POL-20261-1');
	assert.deepEqual(activityRow?.appliedAdjustments.map(row => row.signedChange), ['1.25']);
	assert.ok(result.criteria[0].contributions.some(row => row.amount === '-18.50'));
	assert.equal(contributions[0].amount, '19.75');
});

test('allows negative criteria, clamps both semester bounds and widens arithmetic', () => {
	const large = '2147483625525163.53';
	const upper = calculateStudentTrainingScores('student-1', current, [
		criterion('1', '60', current, '999999.99'), criterion('2', '90', current, '80'),
	], [
		event('large', large, '1', [0, 2147483647]), event('other', '80'),
	]);
	assert.equal(upper.total, '100.00');
	assert.equal(upper.criteria[0].contributions[0].amount, large);
	const lower = calculateStudentTrainingScores('student-1', current, [
		criterion('1', '60', current, '0.10'), criterion('2', '90', current, '-0.11'),
	], [
		event('positive', '0.10', '1'), event('negative', '-0.11'),
	]);
	assert.equal(lower.criteria[1].subtotal, '-0.11');
	assert.equal(lower.total, '0.00');
});

test('excludes attendance and invalidated participation, and retains independently approved credit', () => {
	const source = (id: string, participation: 'attendance_only' | 'invalidated', independent: 'none' | 'approved') => ({
		type: 'activity_participation' as const, activityId: id, scoringSemesterId: current, participation, independent,
	});
	const rows = [
		activity('attendance', { source: source('attendance', 'attendance_only', 'none') }),
		activity('invalidated', { source: source('invalidated', 'invalidated', 'none') }),
		activity('appeal', { source: source('appeal', 'invalidated', 'approved') }),
	];
	const result = calculateStudentTrainingScores('student-1', current, [criterion('1', '25')], rows);
	assert.equal(result.total, '19.75');
	assert.deepEqual(result.criteria[0].contributions.map(row => row.sourceRef), ['appeal']);
	const noRecords = calculateStudentTrainingScores('student-1', current, [criterion('1', '25')], rows.slice(0, 2));
	assert.equal(noRecords.state, 'no_records');
	assert.equal(noRecords.total, '0');
});

test('uses the designated historical semester even when an award was processed in a later term', () => {
	const row = activity('historical', { occurredAt: '2027-03-01T03:00:00Z' });
	const past = calculateStudentTrainingScores('student-1', current, [criterion('1', '25')], [row]);
	const next = calculateStudentTrainingScores('student-1', later, [criterion('1', '10', later)], [row]);
	assert.equal(past.total, '19.75');
	assert.equal(past.criteria[0].contributions[0].policyVersionId, 'POL-20261-1');
	assert.equal(next.state, 'no_records');
});

test('withholds both semesters affected by a legacy duplicate and keeps an opaque stable reference', () => {
	const first = activity('cross-term');
	const second = { ...first, contributionId: 'different-award', criterionId: '2', semesterId: later, amount: '20.75' };
	const records = [first, second];
	const past = calculateStudentTrainingScores('student-1', current, [criterion('1', '25')], records);
	const next = calculateStudentTrainingScores('student-1', later, [criterion('2', '25', later)], [...records].reverse());
	for (const result of [past, next]) {
		assert.equal(result.state, 'integrity_exception');
		assert.equal(result.total, null);
		assert.deepEqual(result.blockers, []);
		assert.equal(result.criteria[0].subtotal, null);
		assert.deepEqual(result.criteria[0].contributions, []);
	}
	const duplicate = past.integrityIssues.find(issue => issue.code === 'DUPLICATE_ACTIVITY_AWARD');
	assert.ok(duplicate);
	assert.ok(next.integrityIssues.some(issue => issue.issueRef === duplicate.issueRef));
	assert.ok(!duplicate.issueRef.includes('cross-term'));
});

test('withholds affected totals for missing configuration, invalid sources and adjustment disagreement', () => {
	const mismatch = activity('retained', { amount: '18.50' });
	const invalid = { ...recognition, contributionId: 'invalid', source: {
		type: 'recognition' as const, recognitionId: null, targetSemesterId: current, approval: 'approved' as const, approvedBase: '9.50',
	} };
	const result = calculateStudentTrainingScores('student-1', current, [
		criterion('1', '25'), criterion('2', null), criterion('3', '20', current, '2'),
	], [mismatch, invalid, event('policy-missing', '18.50'), event('safe', '2', '3')]);
	assert.equal(result.total, null);
	assert.equal(result.state, 'integrity_exception');
	assert.deepEqual(result.blockers, ['SCORING_CONFIGURATION_REQUIRED']);
	assert.deepEqual(result.integrityIssues.map(issue => issue.code), ['INVALID_AWARD_SOURCE', 'INVALID_AWARD_SOURCE']);
	assert.deepEqual(result.criteria.map(row => [row.state, row.subtotal]), [
		['integrity_exception', null], ['configuration_unavailable', null], ['authoritative', '2.00'],
	]);
	const blocked = calculateStudentTrainingScores('student-1', current, [criterion('2', null)], [event('policy-missing', '18.50')]);
	assert.equal(blocked.state, 'configuration_unavailable');
	assert.equal(blocked.total, null);
});

test('withholds inconsistent event effects and wrong-term awards without moving credit', () => {
	const wrongTerm = activity('wrong-term', { semesterId: later });
	const policy = [criterion('1', '25'), criterion('2', '20', current, '0.25')];
	const incompatible = event('wrong-effect', '0.49', '2', [0, 2]);
	const past = calculateStudentTrainingScores('student-1', current, policy, [wrongTerm, incompatible]);
	const next = calculateStudentTrainingScores('student-1', later, [criterion('1', '25', later)], [wrongTerm]);
	assert.equal(past.total, null);
	assert.deepEqual(past.integrityIssues.map(issue => issue.code), ['INVALID_AWARD_SOURCE', 'INVALID_AWARD_SOURCE']);
	assert.equal(next.total, null);
	assert.deepEqual(next.criteria[0].contributions, []);
});

test('keeps pending recognition out and withholds credit with unresolved independent authorization', () => {
	const pending: ScoreEvidence = { ...recognition, source: {
		type: 'recognition', recognitionId: 'rec-pending', targetSemesterId: current, approval: 'pending', approvedBase: null,
	} };
	const unresolved = activity('unresolved', { source: {
		type: 'activity_participation', activityId: 'unresolved', scoringSemesterId: current,
		participation: 'invalidated', independent: 'unresolved',
	} });
	const result = calculateStudentTrainingScores('student-1', current, [criterion('1', '25')], [pending, unresolved]);
	assert.equal(result.state, 'integrity_exception');
	assert.deepEqual(result.integrityIssues.map(issue => issue.code), ['INVALID_AWARD_SOURCE']);
	assert.deepEqual(result.criteria[0].contributions, []);
});

test('withholds both contributions when the same approved adjustment is attributed to two awards', () => {
	const internal = activity('one');
	const external = { ...recognition, amount: '30.75', appliedAdjustments: internal.appliedAdjustments };
	const result = calculateStudentTrainingScores('student-1', current, [criterion('1', '100')], [internal, external]);
	assert.equal(result.total, null);
	assert.equal(result.integrityIssues.length, 2);
	assert.ok(result.integrityIssues.every(issue => issue.code === 'INVALID_AWARD_SOURCE'));
	assert.deepEqual(result.criteria[0].contributions, []);
});
