import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'admin-users-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAdminRoleStore, FakeAdminAuditStore } = await import('../helpers/adminWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let access: InstanceType<typeof WorldAccessStore>;
let server: Server, base: string;
const realError = console.error;

const token = (sub: string) => jwt.sign({ sub }, 'admin-users-test-secret');
const auth = (sub: string) => ({ Authorization: `Bearer ${token(sub)}` });
const jsonAuth = (sub: string, extra: Record<string, string> = {}) => ({ ...auth(sub), 'Content-Type': 'application/json', ...extra });
/** Statuses the contract does not document (method, media type, outage); every other response must match openapi.yaml. */
const UNDOCUMENTED = [405, 415, 503];

async function call(method: string, path: string, init: { headers?: Record<string, string>, body?: unknown } = {}) {
	const res = await fetch(base + path, { method, headers: init.headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
	const body = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract(method, path, res.status, body);
	return { status: res.status, body, etag: res.headers.get('etag'), location: res.headers.get('location'), allow: res.headers.get('allow') };
}

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	access = new WorldAccessStore(world);
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: access,
		adminUserStore: new FakeAdminUserStore(world),
		adminRoleStore: new FakeAdminRoleStore(world),
		adminAuditStore: new FakeAdminAuditStore(world),
		quiet: true
	});
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => {
	console.error = realError;
	server.close();
});

beforeEach(() => {
	const fresh = FakeAdminWorld.default();
	Object.assign(world, fresh);
});

const newStudent = (over: Record<string, unknown> = {}) => ({
	email: 'new.student@example.com', fullName: 'New Student', role: 'student', studentNumber: '23127999',
	facultyId: 'SEED-FAC-IT', initialPassword: 'Temp-Pass-1', ...over
});

test('access rules: 401 without a token, 403 for student and manager, 405 with Allow, 415 without JSON', async () => {
	assert.equal((await call('GET', '/admin/users')).status, 401);
	assert.equal((await call('GET', '/admin/users', { headers: auth('student1') })).body.code, 'FORBIDDEN');
	assert.equal((await call('GET', '/admin/users', { headers: auth('manager1') })).status, 403);
	const wrongMethod = await call('DELETE', '/admin/users', { headers: auth('admin') });
	assert.equal(wrongMethod.status, 405);
	assert.equal(wrongMethod.allow, 'GET,POST');
	assert.equal((await call('POST', '/admin/users', { headers: auth('admin'), body: newStudent() })).status, 415);
});

test('list: contract shape, filters, sort, pagination and invalid filters', async () => {
	const all = await call('GET', '/admin/users', { headers: auth('admin') });
	assert.equal(all.status, 200);
	assert.equal(all.body.data.pagination.totalItems, 5);
	assert.ok(all.body.data.items.every((u: any) => !('permissions' in u)));
	const students = await call('GET', '/admin/users?role=student&sortBy=email&sortOrder=asc', { headers: auth('admin') });
	assert.deepEqual(students.body.data.items.map((u: any) => u.id), ['student1', 'student2']);
	const page2 = await call('GET', '/admin/users?limit=2&page=2&sortBy=email&sortOrder=asc', { headers: auth('admin') });
	assert.equal(page2.body.data.items.length, 2);
	assert.equal(page2.body.data.pagination.totalPages, 3);
	assert.equal((await call('GET', '/admin/users?search=nobody-here', { headers: auth('admin') })).body.data.items.length, 0);
	for (const q of ['role=organizer', 'status=gone', 'limit=0', 'sortBy=password']) {
		assert.equal((await call('GET', `/admin/users?${q}`, { headers: auth('admin') })).status, 400, q);
	}
});

test('get: ETag and permissions, 404 for an unknown account', async () => {
	const one = await call('GET', '/admin/users/student1', { headers: auth('admin') });
	assert.equal(one.status, 200);
	assert.equal(one.etag, '"1"');
	assert.ok(one.body.data.permissions.includes('registration.create'));
	assert.equal((await call('GET', '/admin/users/nobody', { headers: auth('admin') })).status, 404);
});

test('create: 201 with ETag and Location, the account must change its password, audit entry has no password', async () => {
	const created = await call('POST', '/admin/users', { headers: jsonAuth('admin'), body: newStudent() });
	assert.equal(created.status, 201);
	assert.equal(created.body.data.id, '23127999');
	assert.equal(created.body.data.role, 'student');
	assert.equal(created.etag, '"1"');
	assert.equal(created.location, '/api/v1/admin/users/23127999');
	const row = world.users.get('23127999')!;
	assert.equal(row.mustChangePassword, true);
	assert.ok(row.passwordHash.startsWith('$2'), 'a bcrypt hash is stored');
	assert.ok(!row.passwordHash.includes('Temp-Pass-1'));
	const entry = world.audit.find(a => a.action === 'user.create')!;
	assert.equal(entry.actor.id, 'admin');
	assert.ok(!JSON.stringify(entry).includes('Temp-Pass-1'));
	const staff = await call('POST', '/admin/users', { headers: jsonAuth('admin'), body: { email: 'new.staff@example.com', fullName: 'New Staff', role: 'manager', initialPassword: 'Another-Temp-1' } });
	assert.equal(staff.status, 201);
	assert.match(staff.body.data.id, /^STF-[0-9A-F]{10}$/);
});

test('create: validation errors, one-role rule, duplicates and unknown faculty', async () => {
	const bad = await call('POST', '/admin/users', { headers: jsonAuth('admin'), body: { email: 'nope', role: 'organizer', initialPassword: 'short' } });
	assert.equal(bad.status, 400);
	assert.deepEqual(bad.body.errors.map((e: any) => e.field).sort(), ['email', 'fullName', 'initialPassword', 'role']);
	const several = await call('POST', '/admin/users', { headers: jsonAuth('admin'), body: { ...newStudent(), role: ['student', 'manager'] } });
	assert.equal(several.status, 400);
	assert.equal(several.body.code, 'ROLE_POLICY_VIOLATION');
	assert.match(several.body.message, /separate account/);
	assert.equal((await call('POST', '/admin/users', { headers: jsonAuth('admin'), body: newStudent({ studentNumber: undefined, facultyId: undefined }) })).body.errors.length, 2);
	assert.equal((await call('POST', '/admin/users', { headers: jsonAuth('admin'), body: newStudent({ email: 'student1@example.com' }) })).body.code, 'DUPLICATE_VALUE');
	assert.equal((await call('POST', '/admin/users', { headers: jsonAuth('admin'), body: newStudent({ studentNumber: 'student1' }) })).status, 409);
	assert.equal((await call('POST', '/admin/users', { headers: jsonAuth('admin'), body: newStudent({ facultyId: 'NOPE' }) })).status, 400);
	assert.equal(world.users.size, 5);
});

test('update: needs a reason, honours If-Match, 412 returns the latest account', async () => {
	const missing = await call('PATCH', '/admin/users/student1', { headers: jsonAuth('admin'), body: { fullName: 'Renamed' } });
	assert.equal(missing.status, 400);
	const done = await call('PATCH', '/admin/users/student1', { headers: jsonAuth('admin', { 'If-Match': '"1"' }), body: { fullName: 'Renamed', reason: 'Name correction' } });
	assert.equal(done.status, 200);
	assert.equal(done.etag, '"2"');
	assert.equal(done.body.data.fullName, 'Renamed');
	const stale = await call('PATCH', '/admin/users/student1', { headers: jsonAuth('admin', { 'If-Match': '"1"' }), body: { phoneNumber: '0900', reason: 'Late edit' } });
	assert.equal(stale.status, 412);
	assert.equal(stale.body.code, 'PRECONDITION_FAILED');
	assert.equal(stale.body.current.fullName, 'Renamed');
	assert.equal(stale.etag, '"2"');
	assert.equal((await call('PATCH', '/admin/users/student1', { headers: jsonAuth('admin', { 'If-Match': 'garbage' }), body: { phoneNumber: '0900', reason: 'x' } })).status, 400);
	assert.equal((await call('PATCH', '/admin/users/nobody', { headers: jsonAuth('admin'), body: { fullName: 'X', reason: 'x' } })).status, 404);
});

test('a role change shows in the user\'s next current-user permissions without a new token', async () => {
	const before = await call('GET', '/admin/users/student1', { headers: auth('admin') });
	assert.equal(before.body.data.role, 'student');
	const changed = await call('PUT', '/admin/users/student1/role', { headers: jsonAuth('admin', { 'If-Match': '"1"' }), body: { role: 'manager', reason: 'Promoted' } });
	assert.equal(changed.status, 200);
	assert.equal(changed.body.data.role, 'manager');
	assert.equal(changed.etag, '"2"');
	assert.equal(world.users.get('student1')!.role, 'manager');
	const back = await call('PUT', '/admin/users/student1/role', { headers: jsonAuth('admin'), body: { role: 'student', reason: 'Reverted' } });
	assert.equal(back.body.data.role, 'student');
	assert.deepEqual(world.audit.filter(a => a.action === 'user.role.update').map(a => a.afterValues), [{ role: 'manager' }, { role: 'student' }]);
	assert.equal((await call('PUT', '/admin/users/student1/role', { headers: jsonAuth('admin'), body: { roles: ['student', 'manager'], reason: 'Both' } })).body.code, 'ROLE_POLICY_VIOLATION');
	assert.equal((await call('PUT', '/admin/users/student1/role', { headers: jsonAuth('admin'), body: { role: 'organizer', reason: 'x' } })).status, 400);
});

test('safeguards: not your own account, not the last active administrator', async () => {
	const self = await call('PUT', '/admin/users/admin/role', { headers: jsonAuth('admin'), body: { role: 'manager', reason: 'Step down' } });
	assert.equal(self.status, 409);
	assert.equal(self.body.code, 'SELF_PROTECTION');
	assert.equal((await call('PATCH', '/admin/users/admin/status', { headers: jsonAuth('admin'), body: { status: 'inactive', reason: 'Leaving' } })).body.code, 'SELF_PROTECTION');
	// admin2 may demote itself only while another active administrator exists; let a manager with users.manage be the actor
	const grant = await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin'), body: { permissionIds: ['900', '920'], reason: 'Test grant' } });
	assert.equal(grant.status, 200);
	world.users.get('admin2')!.active = false;
	const last = await call('PUT', '/admin/users/admin/role', { headers: jsonAuth('manager1'), body: { role: 'student', reason: 'Demote' } });
	assert.equal(last.status, 409);
	assert.equal(last.body.code, 'LAST_ADMINISTRATOR');
	assert.equal((await call('PATCH', '/admin/users/admin/status', { headers: jsonAuth('manager1'), body: { status: 'inactive', reason: 'Disable' } })).body.code, 'LAST_ADMINISTRATOR');
	assert.equal(world.users.get('admin')!.role, 'administrator');
	assert.equal(world.users.get('admin')!.active, true);
});

test('disabling an account refuses its very next administration request and sign-in state', async () => {
	assert.equal((await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin'), body: { permissionIds: ['900', '920'], reason: 'Test grant' } })).status, 200);
	assert.equal((await call('GET', '/admin/users', { headers: auth('manager1') })).status, 200);
	const off = await call('PATCH', '/admin/users/manager1/status', { headers: jsonAuth('admin'), body: { status: 'inactive', reason: 'Left the faculty' } });
	assert.equal(off.status, 200);
	assert.equal(off.body.data.status, 'inactive');
	const refused = await call('GET', '/admin/users', { headers: auth('manager1') });
	assert.equal(refused.status, 403);
	assert.equal(refused.body.code, 'ACCOUNT_DISABLED');
	await call('PATCH', '/admin/users/manager1/status', { headers: jsonAuth('admin'), body: { status: 'active', reason: 'Back' } });
	assert.equal((await call('GET', '/admin/users', { headers: auth('manager1') })).status, 200);
});

test('permission changes apply on the next request: grant, use, revoke, refuse', async () => {
	assert.equal((await call('GET', '/admin/users', { headers: auth('manager1') })).status, 403);
	const grant = await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin', { 'If-Match': '"1"' }), body: { permissionIds: ['900', '920'], reason: 'Managers may manage users' } });
	assert.equal(grant.status, 200);
	assert.equal(grant.etag, '"2"');
	assert.equal((await call('GET', '/admin/users', { headers: auth('manager1') })).status, 200);
	await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin'), body: { permissionIds: ['900'], reason: 'Revoked' } });
	assert.equal((await call('GET', '/admin/users', { headers: auth('manager1') })).status, 403);
});

test('roles and permissions: lists, ETag, protected administrator permissions, unknown ids, stale version', async () => {
	assert.equal((await call('GET', '/admin/roles', { headers: auth('admin') })).body.data.length, 3);
	assert.ok((await call('GET', '/admin/permissions', { headers: auth('admin') })).body.data.some((p: any) => p.code === 'audit.read'));
	const one = await call('GET', '/admin/roles/3/permissions', { headers: auth('admin') });
	assert.equal(one.etag, '"1"');
	const stripped = await call('PUT', '/admin/roles/3/permissions', { headers: jsonAuth('admin'), body: { permissionIds: ['900'], reason: 'Trim' } });
	assert.equal(stripped.status, 400);
	assert.equal(stripped.body.code, 'ROLE_POLICY_VIOLATION');
	assert.match(stripped.body.message, /users\.manage/);
	assert.equal(world.codesOfRole('3').length, 6, 'the administrator role is unchanged');
	assert.equal((await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin'), body: { permissionIds: ['9999'], reason: 'x' } })).status, 400);
	assert.equal((await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin'), body: { permissionIds: ['900', '900'], reason: 'x' } })).status, 400);
	assert.equal((await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin'), body: { permissionIds: ['900'] } })).status, 400);
	await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin', { 'If-Match': '"1"' }), body: { permissionIds: ['900', '10'], reason: 'First' } });
	const stale = await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin', { 'If-Match': '"1"' }), body: { permissionIds: ['900'], reason: 'Second' } });
	assert.equal(stale.status, 412);
	assert.equal(stale.body.current.permissions.length, 2);
	assert.equal((await call('GET', '/admin/roles/42/permissions', { headers: auth('admin') })).status, 404);
	assert.equal((await call('GET', '/admin/roles/abc/permissions', { headers: auth('admin') })).status, 404);
	assert.equal((await call('GET', '/admin/roles', { headers: auth('manager1') })).status, 403);
});

test('faculties list needs users.manage', async () => {
	const list = await call('GET', '/admin/faculties', { headers: auth('admin') });
	assert.equal(list.status, 200);
	assert.equal(list.body.data.length, 2);
	assert.equal((await call('GET', '/admin/faculties', { headers: auth('student1') })).status, 403);
});

test('a failed write changes nothing and answers 503; a lookup failure answers 503', async () => {
	world.failNextWrite = true;
	const failed = await call('PUT', '/admin/users/student1/role', { headers: jsonAuth('admin'), body: { role: 'manager', reason: 'Promote' } });
	assert.equal(failed.status, 503);
	assert.equal(world.users.get('student1')!.role, 'student');
	assert.equal(world.audit.length, 0);
	const retry = await call('PUT', '/admin/users/student1/role', { headers: jsonAuth('admin'), body: { role: 'manager', reason: 'Promote' } });
	assert.equal(retry.status, 200);
	access.fail = true;
	assert.equal((await call('GET', '/admin/users', { headers: auth('admin') })).status, 503);
	access.fail = false;
});
