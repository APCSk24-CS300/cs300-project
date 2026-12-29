import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HistoryEvidence } from '../../src/repositories/ParticipationHistoryRepository.ts';
import { historyView } from '../../src/services/ParticipationHistoryService.ts';

const row: HistoryEvidence = {
	registrationId: '1', activityId: 'A1', title: 'Activity', completedAt: '2026-11-01T12:00:00Z', scoringSemesterId: '1',
	semesterIds: ['1'], minimum: 1, sessions: 2, associated: 2, attended: 0, verifiedAt: null, invalidatedAt: null,
	verificationAuditId: null, corrected: false, revisedAttendance: true, official: null,
};
const review = (evidence: HistoryEvidence) => historyView(evidence, new Date('2026-11-05T00:00:00Z'));

test('revised history withholds live attendance and prefers official evidence', () => {
	assert.equal(review(row).outcome, 'pending_verification');
	assert.equal(review(row).attendance.countedSessions, null);
	assert.equal(review({ ...row, associated: 0 }).dependencyCode, 'ATTENDANCE_EVIDENCE_UNAVAILABLE');
	const official = { ...row, official: { evaluated: true, eligible: true, attended: 2 }, verifiedAt: '2026-11-06T12:00:00Z' };
	assert.equal(review(official).outcome, 'verified');
	assert.equal(review(official).attendance.countedSessions, 2);
	assert.equal(review({ ...official, invalidatedAt: '2026-11-07T12:00:00Z' }).integrityIssue, 'MISSING_VERIFIED_PARTICIPATION');
	assert.equal(review({ ...official, official: { evaluated: false, eligible: false, attended: 0 } }).dependencyCode,
		'ATTENDANCE_EVIDENCE_UNAVAILABLE');
});

test('scheduled intervals are separate from completion and verification',()=>{
 const scheduleTimes=[{sessionId:'2',startsAt:'2026-11-01T09:00:00Z',endsAt:'2026-11-01T10:00:00Z'}];
 assert.deepEqual(review({...row,scheduleTimes}).scheduleTimes,scheduleTimes);
 assert.equal(review({...row,scheduleTimes}).outcome,'pending_verification');
});
