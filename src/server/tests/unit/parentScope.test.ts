import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeOrigin, type OriginMembership } from '../../src/helper/parentScope.ts';
import { toHistoryEntry, type HistoryRow } from '../../src/helper/activityHistory.ts';

// club 3 < faculty 1 < office 10
const chain = [{ organizationId: '3', name: 'IT Club' }, { organizationId: '1', name: 'Faculty of IT' }, { organizationId: '10', name: 'Student Affairs Office' }];
const member = (organizationId: string, level: OriginMembership['level'], name = organizationId): OriginMembership => ({ organizationId, level, name });

test('a member of the owning organization is not a parent scope, whatever else they hold', () => {
	const out = changeOrigin([member('10', 'office', 'Student Affairs Office'), member('3', 'club', 'IT Club')], chain)!;
	assert.equal(out.actorScope, undefined);
	assert.equal(out.actorOrganizationName, 'IT Club');
	assert.equal(out.owningOrganizationName, 'IT Club');
});

test('a faculty membership above the owner marks faculty and names that faculty; it wins over an office membership', () => {
	const out = changeOrigin([member('10', 'office', 'Student Affairs Office'), member('1', 'faculty', 'Faculty of IT')], chain)!;
	assert.deepEqual(out, { actorScope: 'faculty', actorOrganizationId: '1', actorOrganizationName: 'Faculty of IT', owningOrganizationId: '3', owningOrganizationName: 'IT Club' });
});

test('an office membership marks office, also for an organization the parent links do not reach', () => {
	assert.equal(changeOrigin([member('10', 'office')], chain)!.actorScope, 'office');
	assert.equal(changeOrigin([member('10', 'office')], [{ organizationId: '9', name: 'Loose club' }])!.actorScope, 'office');
	assert.equal(changeOrigin([member('10', 'office')], [chain[2]!])!.actorScope, undefined, 'the office on its own activity');
});

test('a club membership above covers nothing below, and an unknown owner gives no origin', () => {
	const out = changeOrigin([member('1', 'club')], chain)!;
	assert.equal(out.actorScope, undefined);
	assert.equal(out.actorOrganizationName, null);
	assert.equal(changeOrigin([member('1', 'faculty')], []), undefined);
});

const row = (before: HistoryRow['before'], after: HistoryRow['after']): HistoryRow => ({ entryId: '1', occurredAt: '2026-12-03T00:00:00.000Z', action: 'activity.update', reason: 'Activity edited', actorName: 'An', before, after });

test('history: the marker is not a changed field, and no ids are shown', () => {
	const out = toHistoryEntry(row({ title: 'a' }, { title: 'b', activityId: 'ACT-1', attachmentId: '4', actorScope: 'faculty', actorOrganizationId: '1', actorOrganizationName: 'Faculty of IT', owningOrganizationId: '3', owningOrganizationName: 'IT Club' }));
	assert.deepEqual(out.changes, [{ field: 'title', before: 'a', after: 'b' }]);
	assert.equal(out.actorScope, 'faculty');
	assert.equal(out.actorOrganizationName, 'Faculty of IT');
});

test('history: an older office-override row reads as office with the organization unknown, also on a deletion', () => {
	const edit = toHistoryEntry(row({ title: 'a' }, { title: 'b', actorScope: 'office-override' }));
	assert.equal(edit.actorScope, 'office');
	assert.equal(edit.actorOrganizationName, null);
	const removed = toHistoryEntry(row({ fileName: 'x.pdf', actorScope: 'office-override' }, null));
	assert.equal(removed.actorScope, 'office');
	assert.deepEqual(removed.changes, [{ field: 'fileName', before: 'x.pdf', after: null }]);
});

test('history: fields that are empty on both sides are left out, and a row without values has no changes', () => {
	assert.deepEqual(toHistoryEntry(row(null, { title: 'new', description: null })).changes, [{ field: 'title', before: null, after: 'new' }]);
	assert.deepEqual(toHistoryEntry(row(null, null)).changes, []);
	assert.equal(toHistoryEntry(row(null, null)).actorScope, null);
});
