import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRegistrationRequest as v, REASON_MAX } from '../../src/helper/validateRegistrationRequest.ts';

test('activity and registration ids', () => {
	assert.equal(v.activityId('ACT001'), 'ACT001');
	assert.equal(v.activityId('SEED-ACT-COMPLETED'), 'SEED-ACT-COMPLETED');
	for (const bad of ['', 'a b', '../x', 'x'.repeat(65), undefined, 3]) assert.equal(v.activityId(bad), null, String(bad));
	assert.equal(v.registrationId('42'), '42');
	for (const bad of ['0', '-1', '1.5', 'abc', '01', '', undefined]) assert.equal(v.registrationId(bad), null, String(bad));
});

test('register body: optional fields, distinct numeric session ids, booleans', () => {
	assert.deepEqual(v.register(undefined), { ok: true, value: {} });
	assert.deepEqual(v.register({}), { ok: true, value: {} });
	assert.deepEqual(v.register({ sessionIds: ['3', '3', '4'], joinWaitlist: true, acknowledgeConflicts: false }),
		{ ok: true, value: { sessionIds: ['3', '4'], joinWaitlist: true, acknowledgeConflicts: false } });

	const bad = v.register({ sessionIds: [3], joinWaitlist: 'yes' });
	assert.equal(bad.ok, false);
	assert.deepEqual(!bad.ok && bad.errors.map((e) => [e.field, e.code]), [['sessionIds', 'INVALID_TYPE'], ['joinWaitlist', 'INVALID_TYPE']]);
	assert.equal(v.register([]).ok, false);
	assert.equal(v.register({ sessionIds: 'x' }).ok, false);
});

test('manager cancel needs a trimmed reason of at most 500 characters', () => {
	assert.deepEqual(v.managerCancel({ reason: '  Duplicate  ' }), { ok: true, value: { reason: 'Duplicate' } });
	for (const body of [undefined, {}, { reason: '   ' }, { reason: null }]) {
		const r = v.managerCancel(body);
		assert.equal(!r.ok && r.errors[0]!.code, 'REQUIRED');
	}
	const r = v.managerCancel({ reason: 5 });
	assert.equal(!r.ok && r.errors[0]!.code, 'INVALID_TYPE');
	const long = v.managerCancel({ reason: 'x'.repeat(REASON_MAX + 1) });
	assert.equal(!long.ok && long.errors[0]!.code, 'TOO_LONG');
});

test('manager filters', () => {
	assert.deepEqual(v.managerFilters({}), { ok: true, value: {} });
	assert.deepEqual(v.managerFilters({ status: 'waitlisted', facultyId: 'IT', enrollmentYear: '2024', q: ' an ' }),
		{ ok: true, value: { status: 'waitlisted', facultyId: 'IT', enrollmentYear: 2024, q: 'an' } });
	const bad = v.managerFilters({ status: 'pending', enrollmentYear: '24', q: ['a', 'b'] });
	assert.deepEqual(!bad.ok && bad.errors.map((e) => e.field), ['status', 'enrollmentYear', 'q']);
});
