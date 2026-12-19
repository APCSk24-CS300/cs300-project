// The account permission model through the application (spec 008, UC-29): every new and changed operation, checked against
// openapi.yaml, with the acceptance criteria of the specification.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'permission-model-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAccountPermissionStore, FakeAdminRoleStore, FakeAdminAuditStore, FakeAdminImportStore } =
	await import('../helpers/adminWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let server: Server, base: string;
const realError = console.error;
const UNDOCUMENTED = [405, 415, 503];

async function call(method: string, path: string, sub: string, body?: unknown, extra: Record<string, string> = {}) {
	const headers: Record<string, string> = { Authorization: `Bearer ${jwt.sign({ sub }, 'permission-model-test-secret')}`, ...extra };
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
	const json = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract(method, path, res.status, json);
	return { status: res.status, body: json, etag: res.headers.get('etag') };
}

const ids = (...codes: string[]) => codes.map(c => world.idOf(c));
const own = (user: string) => [...world.userPermissions.get(user)!];

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	const users = new FakeAdminUserStore(world);
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: new WorldAccessStore(world),
		adminUserStore: users,
		accountPermissionStore: new FakeAccountPermissionStore(world),
		adminRoleStore: new FakeAdminRoleStore(world),
		adminAuditStore: new FakeAdminAuditStore(world),
		adminImportStore: new FakeAdminImportStore(world, users),
		// the AI and hub routes ask this store on every request; the other stores only have to exist for an allowed call
		identityStore: {
			getRoles: async (id: string) => world.users.get(id)?.active ? [world.users.get(id)!.role as any] : [],
			getFacultyId: async () => null,
			hasPermission: async (id: string, code: string) => world.users.get(id)?.active === true && world.ownCodes(id).includes(code)
		},
		serviceLinkStore: {} as any,
		managerLookupStore: {} as any,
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
	Object.assign(world, FakeAdminWorld.default());
});

test('read an account: its own set, the allowed set, the role default, ETag and why it is read-only', async () => {
	const res = await call('GET', '/admin/users/manager1/permissions', 'admin');
	assert.equal(res.status, 200);
	assert.equal(res.etag, '"1"');
	assert.deepEqual(res.body.data.permissions.map((p: any) => p.code), ['activity.manage', 'ai.chat']);
	assert.deepEqual(res.body.data.allowed.map((p: any) => p.code), ['activity.manage', 'activity.reports.view', 'ai.chat']);
	assert.equal(res.body.data.readOnlyReason, null);
	assert.equal((await call('GET', '/admin/users/admin/permissions', 'admin')).body.data.readOnlyReason, 'self');
	world.revoke('admin2', 'administrators.manage');
	assert.equal((await call('GET', '/admin/users/admin/permissions', 'admin2')).body.data.readOnlyReason, 'administrators_manage_required');
	assert.equal((await call('GET', '/admin/users/nobody/permissions', 'admin')).status, 404);
	assert.equal((await call('GET', '/admin/users/manager1/permissions', 'student1')).status, 403);
});

test('replace one account: only that account changes, applied on its next request, audited with before, after and reason', async () => {
	const res = await call('PUT', '/admin/users/admin2/permissions', 'admin', { permissionIds: ids('audit.read'), reason: 'Audit only' }, { 'If-Match': '"1"' });
	assert.equal(res.status, 200);
	assert.equal(res.etag, '"2"');
	assert.equal((await call('GET', '/admin/users', 'admin2')).status, 403, 'users.manage is gone on the very next request');
	assert.equal((await call('GET', '/admin/audit-logs', 'admin2')).status, 200);
	assert.deepEqual(world.ownCodes('manager1'), ['activity.manage', 'ai.chat']);
	const entry = world.audit.at(-1)!;
	assert.equal(world.audit.length, 1);
	assert.equal(entry.action, 'administrator.governance.update');
	assert.equal(entry.reason, 'Audit only');
	assert.deepEqual(entry.afterValues, { permissions: ['audit.read'] });
	assert.ok((entry.beforeValues as any).permissions.includes('users.manage'));
});

test('replace refusals: body, unknown id, self, stale version, student asking for ai.usage.read', async () => {
	const bad = (body: unknown, extra = {}) => call('PUT', '/admin/users/student1/permissions', 'admin', body, extra);
	assert.equal((await bad({ permissionIds: [] })).status, 400);
	assert.equal((await bad({ reason: 'x' })).status, 400);
	assert.equal((await bad({ permissionIds: ['9999'], reason: 'x' })).body.errors[0].code, 'UNKNOWN_PERMISSION');
	const outside = await bad({ permissionIds: ids('ai.chat', 'ai.usage.read'), reason: 'x' });
	assert.equal(outside.status, 422);
	assert.equal(outside.body.code, 'PERMISSION_NOT_ALLOWED_FOR_ROLE');
	assert.deepEqual(outside.body.errors.map((e: any) => e.message), ['ai.usage.read']);
	assert.equal((await bad({ permissionIds: [], reason: 'x' }, { 'If-Match': '"9"' })).status, 412);
	assert.equal((await call('PUT', '/admin/users/admin/permissions', 'admin', { permissionIds: [], reason: 'x' })).body.code, 'SELF_PROTECTION');
	assert.equal(world.audit.length, 0);
	assert.deepEqual(world.ownCodes('student1'), ['ai.chat', 'registration.create']);
});

test('a student cannot be given ai.usage.read through any operation (SC-002)', async () => {
	const forbidden = ids('ai.usage.read');
	const newStudent = { email: 's9@example.com', fullName: 'S Nine', role: 'student', studentNumber: '23127999', facultyId: 'SEED-FAC-IT', initialPassword: 'Temp-Pass-1' };
	assert.equal((await call('POST', '/admin/users', 'admin', { ...newStudent, permissionIds: forbidden })).status, 422);
	assert.equal((await call('PUT', '/admin/users/student1/permissions', 'admin', { permissionIds: forbidden, reason: 'x' })).status, 422);
	assert.equal((await call('PUT', '/admin/users/manager1/role', 'admin', { role: 'student', permissionIds: forbidden, reason: 'x' })).status, 422);
	assert.equal((await call('PUT', '/admin/roles/1/permissions', 'admin', { permissionIds: forbidden, reason: 'x' })).status, 422);
	assert.equal(world.users.has('23127999'), false);
});

test('create: the default without a set, exactly the reviewed set with one', async () => {
	const body = { email: 'm9@example.com', fullName: 'M Nine', role: 'manager', initialPassword: 'Temp-Pass-1' };
	const withDefault = await call('POST', '/admin/users', 'admin', body);
	assert.equal(withDefault.status, 201);
	assert.deepEqual(withDefault.body.data.permissions, ['activity.manage', 'ai.chat']);
	const reviewed = await call('POST', '/admin/users', 'admin', { ...body, email: 'm10@example.com', permissionIds: ids('activity.reports.view') });
	assert.deepEqual(reviewed.body.data.permissions, ['activity.reports.view']);
	assert.deepEqual((world.audit.at(-1)!.afterValues as any).permissions, ['activity.reports.view']);
	assert.equal(world.audit.length, 2);
});

test('role change gives the reviewed set of the new role; an unchanged role with another set is refused', async () => {
	const changed = await call('PUT', '/admin/users/student1/role', 'admin', { role: 'manager', permissionIds: ids('ai.chat'), reason: 'Promoted' });
	assert.equal(changed.status, 200);
	assert.deepEqual(changed.body.data.permissions, ['ai.chat']);
	const same = await call('PUT', '/admin/users/student1/role', 'admin', { role: 'manager', permissionIds: ids('activity.manage'), reason: 'x' });
	assert.equal(same.status, 400);
	assert.equal(same.body.errors[0].code, 'ROLE_UNCHANGED');
});

test('governance: admin1 creates admin2, takes administrators.manage away, and admin2 is limited', async () => {
	const made = await call('POST', '/admin/users', 'admin', {
		email: 'gov@example.com', fullName: 'Gov', role: 'administrator', initialPassword: 'Temp-Pass-1',
		permissionIds: [...world.rolePermissions.get('3')!, ...ids('administrators.manage')]
	});
	assert.equal(made.status, 201);
	const gov = made.body.data.id;
	world.users.get(gov)!.mustChangePassword = false;
	assert.equal((await call('PUT', `/admin/users/${gov}/permissions`, 'admin', { permissionIds: [...world.rolePermissions.get('3')!], reason: 'Limit' })).status, 200);
	for (const [method, path, body] of [
		['PUT', '/admin/users/admin/permissions', { permissionIds: [], reason: 'x' }],
		['PUT', '/admin/users/admin/role', { role: 'manager', reason: 'x' }],
		['PATCH', '/admin/users/admin/status', { status: 'inactive', reason: 'x' }],
		['POST', '/admin/users/admin/temporary-password', { reason: 'x' }],
		['PUT', '/admin/users/student1/role', { role: 'administrator', reason: 'x' }],
		['POST', '/admin/users', { email: 'z@example.com', fullName: 'Z', role: 'administrator', initialPassword: 'Temp-Pass-1' }],
		['PUT', '/admin/roles/3/permissions', { permissionIds: [...world.rolePermissions.get('3')!], reason: 'x' }]
	] as [string, string, unknown][]) {
		const res = await call(method, path, gov, body);
		assert.equal(res.status, 403, `${method} ${path}`);
		assert.equal(res.body.code, 'ADMINISTRATORS_MANAGE_REQUIRED', `${method} ${path}`);
	}
	assert.equal((await call('GET', '/admin/roles/3/default-application', gov)).status, 403);
	assert.equal((await call('POST', '/admin/roles/3/default-application', gov, { userIds: ['admin'], reason: 'x' })).status, 403);
});

test('the last active holder of a protected code cannot be removed, demoted or disabled (409)', async () => {
	world.revoke('admin', 'audit.read');
	for (const [method, path, body] of [
		['PUT', '/admin/users/admin2/permissions', { permissionIds: own('admin2').filter(i => i !== world.idOf('audit.read')), reason: 'x' }],
		['PUT', '/admin/users/admin2/role', { role: 'manager', reason: 'x' }],
		['PATCH', '/admin/users/admin2/status', { status: 'inactive', reason: 'x' }]
	] as [string, string, unknown][]) {
		const res = await call(method, path, 'admin', body);
		assert.equal(res.status, 409, `${method} ${path}`);
		assert.equal(res.body.code, 'LAST_PERMISSION_HOLDER', `${method} ${path}`);
	}
	// the only holder of administrators.manage is necessarily the caller
	world.revoke('admin2', 'administrators.manage');
	assert.equal((await call('PUT', '/admin/users/admin/permissions', 'admin', { permissionIds: [], reason: 'x' })).body.code, 'SELF_PROTECTION');
	assert.equal(world.audit.length, 0);
});

test('role default: the allowed set is shown, a change reaches only later accounts, apply shows the list and then changes it', async () => {
	const role = await call('GET', '/admin/roles/2/permissions', 'admin');
	assert.deepEqual(role.body.data.allowed.map((p: any) => p.code), ['activity.manage', 'activity.reports.view', 'ai.chat']);
	assert.equal((await call('PUT', '/admin/roles/2/permissions', 'admin', { permissionIds: ids('activity.reports.view'), reason: 'Reports only' })).status, 200);
	assert.deepEqual(world.ownCodes('manager1'), ['activity.manage', 'ai.chat'], 'existing accounts keep their set');
	const preview = await call('GET', '/admin/roles/2/default-application', 'admin');
	assert.equal(preview.status, 200);
	assert.equal(preview.etag, '"2"');
	assert.deepEqual(preview.body.data.accounts.map((a: any) => [a.userId, a.added, a.removed]), [['manager1', ['activity.reports.view'], ['activity.manage', 'ai.chat']]]);
	const stale = await call('POST', '/admin/roles/2/default-application', 'admin', { userIds: ['student1'], reason: 'x' }, { 'If-Match': '"2"' });
	assert.equal(stale.status, 412);
	assert.equal((await call('POST', '/admin/roles/2/default-application', 'admin', { userIds: [], reason: 'x' })).status, 400);
	const applied = await call('POST', '/admin/roles/2/default-application', 'admin', { userIds: ['manager1'], reason: 'Align' }, { 'If-Match': '"2"' });
	assert.deepEqual(applied.body.data, { updated: 1 });
	assert.deepEqual(world.ownCodes('manager1'), ['activity.reports.view']);
	assert.equal(world.audit.filter(a => a.action === 'role.default.apply').length, 1);
	assert.deepEqual((await call('GET', '/admin/roles/2/default-application', 'admin')).body.data.accounts, []);
	assert.equal((await call('GET', '/admin/roles/77/default-application', 'admin')).status, 404);
});

test('applying the administrator default keeps administrators.manage as each account has it and never touches the caller', async () => {
	await call('PUT', '/admin/roles/3/permissions', 'admin', { permissionIds: [...world.rolePermissions.get('3')!].filter(i => i !== world.idOf('ai.usage.read')), reason: 'x' });
	const preview = await call('GET', '/admin/roles/3/default-application', 'admin');
	assert.deepEqual(preview.body.data.accounts.map((a: any) => a.userId), ['admin2']);
	assert.equal((await call('POST', '/admin/roles/3/default-application', 'admin', { userIds: ['admin2'], reason: 'x' })).status, 200);
	assert.ok(world.ownCodes('admin2').includes('administrators.manage'));
	assert.ok(world.ownCodes('admin').includes('ai.usage.read'));
	assert.equal((await call('PUT', '/admin/roles/3/permissions', 'admin', { permissionIds: [...world.rolePermissions.get('3')!, ...ids('administrators.manage')], reason: 'x' })).status, 422);
});

test('import: a row that concerns an administrator needs administrators.manage', async () => {
	world.revoke('admin2', 'administrators.manage');
	const upload = async (resource: string, csv: string, sub: string) => {
		const form = new FormData();
		form.set('resource', resource);
		form.set('file', new Blob([csv], { type: 'text/csv' }), 'rows.csv');
		const res = await fetch(`${base}/admin/imports`, { method: 'POST', headers: { Authorization: `Bearer ${jwt.sign({ sub }, 'permission-model-test-secret')}` }, body: form });
		return await res.json() as any;
	};
	const users = await upload('users', 'email,fullName,role\nnew.admin@example.com,New Admin,administrator\nnew.manager@example.com,New Manager,manager\n', 'admin2');
	assert.deepEqual(users.data.rows.map((r: any) => r.status), ['invalid', 'valid']);
	assert.equal(users.data.rows[0].errors[0].code, 'ADMINISTRATORS_MANAGE_REQUIRED');
	const roles = await upload('user-role', 'email,role\nadmin@example.com,manager\n', 'admin2');
	assert.equal(roles.data.rows[0].errors[0].code, 'ADMINISTRATORS_MANAGE_REQUIRED');
	const allowed = await upload('users', 'email,fullName,role\nok.admin@example.com,Ok Admin,administrator\n', 'admin');
	assert.equal(allowed.data.rows[0].status, 'valid');
});

test('a revoked code is refused on the next request by the AI, hub and manager routes too (SC-004)', async () => {
	for (const [user, code, method, path] of [
		['student1', 'ai.chat', 'POST', '/ai/chat'],
		['manager1', 'hub.services.read', 'GET', '/hub/services'],
		['manager1', 'activity.manage', 'GET', '/manager/organizations']
	] as [string, string, string, string][]) {
		const status = async () => (await fetch(base + path, {
			method, headers: { Authorization: `Bearer ${jwt.sign({ sub: user }, 'permission-model-test-secret')}`, 'Content-Type': 'application/json' },
			body: method === 'POST' ? '{}' : undefined
		})).status;
		world.force(user, code);
		const allowed = await status();
		assert.ok(allowed !== 401 && allowed !== 403, `${path} with ${code} answered ${allowed}`);
		world.revoke(user, code);
		assert.equal(await status(), 403, `${path} without ${code}`);
	}
});
