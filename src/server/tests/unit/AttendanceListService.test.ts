import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewAttendanceList } from '../../src/services/AttendanceListService.ts';

const session = {
	sessionId: '1', startsAt: new Date(0), endsAt: new Date(1), location: null, registeredCount: 1, attendedCount: 1,
	listState: 'saved_nonempty' as const, registrationEvidenceAvailable: true, revision: '1',
};
const roster = [{ registrationId: '1', studentNumber: '01', studentName: 'Student', registrationEligible: true, inList: true }];

test('an excluded invalid file cannot replace a saved list with zero valid rows', () => {
	const review = reviewAttendanceList(session, roster,
		[{ rowId: '1', rowNumber: 2, studentNumber: 'missing', excluded: true }], 'replace', true, 'csv');
	assert.equal(review.canSave, false);
	assert.equal(review.counts.excluded, 1);
	assert.equal(review.requiresDestructiveAcknowledgement, true);
	assert.equal(review.requiresReason, true);
	const manual = reviewAttendanceList(session, roster, [], 'replace', true, 'manual');
	assert.equal(manual.canSave, true);
	assert.deepEqual(manual.final, []);
	assert.deepEqual(manual.removed.map(student => student.registrationId), ['1']);
	assert.equal(manual.counts.removed, 1);
	assert.equal(manual.counts.finalCount, 0);
	assert.equal(manual.requiresDestructiveAcknowledgement, true);
	assert.equal(manual.requiresReason, true);
});

test('duplicate matched IDs are counted once without adding an existing attendee', () => {
	const review = reviewAttendanceList(session, roster,
		[{ rowId: '1', rowNumber: 2, studentNumber: '01' }, { rowId: '2', rowNumber: 3, registrationId: '1' }],
		'add', false, 'manual');
	assert.equal(review.canSave, true);
	assert.equal(review.counts.alreadyPresent, 1);
	assert.equal(review.counts.duplicatesSkipped, 1);
	assert.equal(review.counts.added, 0);
	assert.equal(review.counts.finalCount, 1);
});
