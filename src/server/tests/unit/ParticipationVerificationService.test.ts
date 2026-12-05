import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateEligibility } from '../../src/services/ParticipationReviewService.ts';
import { deadline, evidence } from '../helpers/function7Fixtures.ts';

test('verification stays pending through equality and switches immediately after the original deadline', () => {
	for (const [delta, expected] of [[-1, 'pending_verification'], [0, 'pending_verification'], [1, 'overdue']] as const) {
		const result = evaluateEligibility(evidence, 2, new Date(deadline.getTime() + delta));
		assert.equal(result.deadlineAt, deadline.toISOString());
		assert.equal(result.status, expected);
		assert.deepEqual(result.candidates.map(row => row.registrationId), ['1']);
		assert.equal(result.candidates[0].currentOutcome, expected);
		assert.deepEqual(result.counts, { confirmed: 4, eligible: 2, outstanding: 1, verified: 1, unavailable: 1 });
		assert.ok(result.blockers.includes('SCORING_CONFIGURATION_REQUIRED'));
		assert.ok(result.blockers.includes('ATTENDANCE_EVIDENCE_UNAVAILABLE'));
	}
});

test('missing completion does not invent lifecycle or deadline and unsupported threshold never creates a workset', () => {
	const result = evaluateEligibility({ ...evidence, completedAt: null }, null, deadline);
	assert.equal(result.completedAt, null);
	assert.equal(result.deadlineAt, null);
	assert.equal(result.status, null);
	assert.deepEqual(result.candidates, []);
	assert.ok(result.blockers.includes('COMPLETION_ANCHOR_UNAVAILABLE'));
	assert.ok(result.blockers.includes('SCORING_CONFIGURATION_REQUIRED'));
});
