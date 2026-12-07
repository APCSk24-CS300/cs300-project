import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveActivityPolicy, type PublishedActivityPolicy } from '../../src/services/Function7Policy.ts';

const activity = { activityId: 'A1', scoringSemesterId: '1' };
const historical = { activityId: 'A1', criterionId: '8', semesterId: '1', policyVersionId: '12',
	fixedPoints: '125.75', criterionMax: '40.00', approvalRef: 'approved-1' } satisfies PublishedActivityPolicy;
const newer = { ...historical, semesterId: '2', policyVersionId: '13', fixedPoints: '3.50', approvalRef: 'approved-2' };
const versions = [
	{ policyVersionId: '12', criterionId: '8', semesterId: '1' },
	{ policyVersionId: '13', criterionId: '8', semesterId: '2' },
];

test('activity resolves the exact fixed value for its designated historical semester', () => {
	assert.deepEqual(resolveActivityPolicy(activity, [newer, historical], versions), { kind: 'resolved', policy: historical });
	assert.deepEqual(resolveActivityPolicy({ ...activity, scoringSemesterId: '2' }, [historical, newer], versions),
		{ kind: 'resolved', policy: newer });
	assert.equal(resolveActivityPolicy(activity, [{ ...historical, fixedPoints: '0.00' }], versions).kind, 'resolved');
});

test('policy resolution fails closed on absent, ambiguous, and incompatible evidence', () => {
	assert.deepEqual(resolveActivityPolicy({ ...activity, scoringSemesterId: null }, [historical], versions), { kind: 'missing' });
	assert.deepEqual(resolveActivityPolicy(activity, [newer], versions), { kind: 'missing' });
	assert.deepEqual(resolveActivityPolicy(activity, [historical, { ...historical, criterionId: '9' }], versions), { kind: 'ambiguous' });
	assert.deepEqual(resolveActivityPolicy(activity, [historical, historical], versions), { kind: 'ambiguous' });
	assert.deepEqual(resolveActivityPolicy(activity, [historical], [versions[1]]), { kind: 'incompatible' });
	for (const patch of [{ fixedPoints: '-2.00' }, { fixedPoints: '1000000.00' }, { fixedPoints: '1.001' },
		{ fixedPoints: 'NaN' }, { criterionMax: '0.00' }, { approvalRef: ' ' }, { policyVersionId: '13' }]) {
		assert.deepEqual(resolveActivityPolicy(activity, [{ ...historical, ...patch }], versions), { kind: 'incompatible' });
	}
});
