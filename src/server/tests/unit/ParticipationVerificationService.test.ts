import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateEligibility } from '../../src/services/ParticipationReviewService.ts';
import { deadline, evidence } from '../helpers/function7Fixtures.ts';
import { evaluateSavedParticipation } from '../../src/services/ParticipationProposal.ts';
import type { ProposalEvidence } from '../../src/repositories/ParticipationReviewRepository.ts';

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

const initial: ProposalEvidence = {
	activity: { activityId: 'fixture', minimum: 2, scoringSemesterId: null }, completion: [],
	sessions: ['1', '2'].map(sessionId => ({ sessionId, valid: true, saved: true, revision: '1',
		members: [{ registrationId: '1', studentNumber: 'student-1' }] })),
	registrations: [{ registrationId: '1', studentNumber: 'student-1', studentName: 'Student One', studentIdentity: true,
		confirmedAt: '2026-11-01T00:00:00Z', sessionIds: ['1', '2'] }],
	policy: { authority: 'unavailable', designatedSemester: null, bindings: [], semesterVersions: [] },
	awards: { authority: 'unavailable', participations: [], scores: [], changes: [], adjustments: [], appeals: [], recognitions: [] },
};

test('participation requires the minimum and every mandatory session, with optional attendance counted', () => {
	const student = initial.registrations[0];
	const [first, second] = initial.sessions;
	const mandatory = { ...first, mandatory:true };
	const optional = { ...second, mandatory:false };
	const eligible = (sessions: ProposalEvidence['sessions']) =>
		evaluateSavedParticipation({ ...initial, sessions, registrations:[student] }).evaluated[0]?.eligible;
	assert.equal(eligible([mandatory,optional]),true);
	assert.equal(eligible([mandatory,{ ...optional,members:[] }]),false);
	const thresholdMet = { ...initial, activity:{ ...initial.activity, minimum:1 } };
	assert.equal(evaluateSavedParticipation({ ...thresholdMet, sessions:[{ ...mandatory,members:[] },optional] }).evaluated[0]?.eligible,false);
	assert.equal(evaluateSavedParticipation({ ...thresholdMet, sessions:[{ ...mandatory,mandatory:false,members:[] },optional] }).evaluated[0]?.eligible,true);
});

test('qualifying threshold counts distinct sessions and invalid evidence yields no classification', () => {
	const result = evaluateSavedParticipation(initial);
	assert.equal(result.hasProposal, true);
	assert.deepEqual(result.evaluated.map(row => [row.eligible, row.attendedSessionIds]), [[true, ['1', '2']]]);
	for (const threshold of [null, 0, 1.5, 3]) {
		const invalid = evaluateSavedParticipation({ ...initial, activity: { ...initial.activity, minimum: threshold } });
		assert.equal(invalid.hasProposal, false);
		assert.ok(invalid.blockers.includes('INVALID_THRESHOLD'));
	}
	const session = initial.sessions[0];
	const duplicate = evaluateSavedParticipation({ ...initial, sessions: [{ ...session, members: [...session.members, ...session.members] }, initial.sessions[1]] });
	assert.ok(duplicate.blockers.includes('DATA_INTEGRITY_VIOLATION'));
	assert.deepEqual(duplicate.evaluated, []);
	const registrations = [...initial.registrations, { ...initial.registrations[0], registrationId: '2' }];
	const ambiguous = evaluateSavedParticipation({ ...initial, registrations });
	assert.ok(ambiguous.blockers.includes('REGISTRATION_EVIDENCE_UNAVAILABLE'));
	assert.deepEqual(ambiguous.evaluated, []);
});
