import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireAssignedReview, requireRequestActor, requireRequestEvidence, requireRequestOwner,
	requireRequestRouting } from '../../src/middleware/RequireRequestAccess.ts';

const account = (role: string, permission?: string) => ({
	active: true, mustChangePassword: false, roles: [role], permissions: permission ? [permission] : [],
});
const student = account('student', 'appeal.submit');
const manager = account('manager', 'appeal.review');

test('request access uses one live role, an active account and effective permission', () => {
	assert.doesNotThrow(() => requireRequestOwner(student, 'owner', 'owner'));
	assert.throws(() => requireRequestOwner(student, 'other', 'owner'), { code: 'NOT_FOUND' });
	assert.throws(() => requireRequestActor(null, 'student'), { code: 'UNAUTHENTICATED' });
	assert.throws(() => requireRequestActor({ ...student, active: false }, 'student'), { code: 'ACCOUNT_DISABLED' });
	assert.throws(() => requireRequestActor({ ...student, mustChangePassword: true }, 'student'), { code: 'PASSWORD_CHANGE_REQUIRED' });
	assert.throws(() => requireRequestActor({ ...student, roles: ['student', 'manager'] }, 'student'), { code: 'FORBIDDEN' });
	assert.throws(() => requireRequestOwner({ ...student, permissions: [] }, 'owner', 'owner'), { code: 'FORBIDDEN' });
});

test('assignment, historical evidence and Administrator routing require their own scope', () => {
	assert.doesNotThrow(() => requireAssignedReview(manager, 'manager', 'manager', 'allowed'));
	assert.throws(() => requireAssignedReview(manager, 'other', 'manager', 'allowed'), { code: 'NOT_FOUND' });
	assert.throws(() => requireAssignedReview(manager, 'manager', 'manager', 'denied'), { code: 'NOT_FOUND' });
	assert.throws(() => requireAssignedReview(manager, 'manager', 'manager', 'unavailable'), { code: 'SERVICE_UNAVAILABLE' });
	assert.throws(() => requireRequestRouting(account('administrator'), undefined), { code: 'SERVICE_UNAVAILABLE' });
	assert.doesNotThrow(() => requireRequestRouting(account('administrator'), 'allowed'));
	const evidence = { actorId: 'manager', currentAssignee: 'manager', ownerId: 'owner', terminalOrHistorical: true };
	assert.throws(() => requireRequestEvidence(manager, evidence), { code: 'NOT_FOUND' });
	assert.doesNotThrow(() => requireRequestEvidence(manager, { ...evidence, historicalGrant: 'allowed' }));
	assert.throws(() => requireRequestEvidence(account('administrator'), { ...evidence, historicalGrant: 'allowed' }),
		{ code: 'FORBIDDEN' });
});
