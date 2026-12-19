import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertMatchesContract } from '../helpers/openapiContract.ts';

const goodList = { success: true, data: { items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 } } };

test('a body that matches the documented 200 passes', () => {
	assertMatchesContract('GET', '/admin/users?page=1', 200, goodList);
	assertMatchesContract('GET', '/api/v1/admin/users', 200, goodList);
});

test('a body that breaks the schema fails with the location', () => {
	assert.throws(() => assertMatchesContract('GET', '/admin/users', 200, { success: true, data: { items: 'x', pagination: {} } }), /does not match openapi.yaml/);
	assert.throws(() => assertMatchesContract('GET', '/admin/users', 200, { success: true }), /does not match openapi.yaml/);
});

test('error bodies are checked against ErrorResponse through the shared responses', () => {
	assertMatchesContract('GET', '/admin/users', 403, { success: false, code: 'FORBIDDEN', message: 'No' });
	assert.throws(() => assertMatchesContract('GET', '/admin/users', 403, { success: false }), /does not match/);
});

test('path templates match, and undocumented operations or statuses are reported', () => {
	assertMatchesContract('GET', '/admin/users/u1', 404, { success: false, code: 'NOT_FOUND', message: 'Nope' });
	assert.throws(() => assertMatchesContract('GET', '/admin/nothing-here', 200, {}), /No path in openapi.yaml/);
	assert.throws(() => assertMatchesContract('GET', '/admin/users', 418, {}), /does not document status 418/);
	assert.throws(() => assertMatchesContract('TRACE', '/admin/users', 200, {}), /not defined/);
});

test('a nullable object accepts null and rejects a wrong type', () => {
	// Profile.role is nullable in contract 1.3.0 (UC-01 A6).
	const profile = { id: 'u1', email: 'a@b.c', fullName: 'A', phoneNumber: null, academicInfo: null, role: null, mustChangePassword: false, status: 'active' };
	assertMatchesContract('GET', '/profile', 200, { success: true, data: profile });
	assert.throws(() => assertMatchesContract('GET', '/profile', 200, { success: true, data: { ...profile, mustChangePassword: 'yes' } }), /does not match/);
});
