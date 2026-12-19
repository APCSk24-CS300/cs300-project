// Who may call the permission operations (spec 008 T018): student, manager, administrator without and with
// administrators.manage, and a disabled administrator.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'permission-matrix-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAccountPermissionStore, FakeAdminRoleStore } = await import('../helpers/adminWorld.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let server: Server, base: string;
const realError = console.error;

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: new WorldAccessStore(world),
		adminUserStore: new FakeAdminUserStore(world),
		accountPermissionStore: new FakeAccountPermissionStore(world),
		adminRoleStore: new FakeAdminRoleStore(world),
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
	fresh.addUser({
		id: 'plain', email: 'plain@example.com', fullName: 'User plain', phoneNumber: null, active: true, facultyId: null,
		role: 'administrator', createdAt: '2026-09-01T00:00:00.000Z', version: 1, mustChangePassword: false, passwordHash: 'hash'
	});
	fresh.users.get('admin2')!.active = false;
	Object.assign(world, fresh);
});

type Expected = [student: number, manager: number, plain: number, governor: number, disabled: number];

/** [method, path, body, expected status per caller]. */
const MATRIX: [string, string, (() => unknown) | null, Expected][] = [
	['GET', '/admin/users/manager1/permissions', null, [403, 403, 200, 200, 403]],
	['PUT', '/admin/users/manager1/permissions', () => ({ permissionIds: [world.idOf('ai.chat')], reason: 'x' }), [403, 403, 200, 200, 403]],
	['GET', '/admin/users/admin/permissions', null, [403, 403, 200, 200, 403]],
	['PUT', '/admin/users/plain2/permissions', () => ({ permissionIds: [], reason: 'x' }), [403, 403, 404, 404, 403]],
	['GET', '/admin/roles', null, [403, 403, 200, 200, 403]],
	['GET', '/admin/roles/2/permissions', null, [403, 403, 200, 200, 403]],
	['PUT', '/admin/roles/2/permissions', () => ({ permissionIds: [world.idOf('ai.chat')], reason: 'x' }), [403, 403, 200, 200, 403]],
	['PUT', '/admin/roles/3/permissions', () => ({ permissionIds: [...world.rolePermissions.get('3')!], reason: 'x' }), [403, 403, 403, 200, 403]],
	['GET', '/admin/roles/2/default-application', null, [403, 403, 200, 200, 403]],
	['GET', '/admin/roles/3/default-application', null, [403, 403, 403, 200, 403]],
	['PATCH', '/admin/users/admin/status', () => ({ status: 'inactive', reason: 'x' }), [403, 403, 403, 409, 403]]
];

const CALLERS = ['student1', 'manager1', 'plain', 'admin', 'admin2'];

async function call(method: string, path: string, sub: string | null, body: unknown) {
	const headers: Record<string, string> = {};
	if (sub) headers.Authorization = `Bearer ${jwt.sign({ sub }, 'permission-matrix-test-secret')}`;
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
	return { status: res.status, body: await res.json() as any };
}

for (const [method, path, body, expected] of MATRIX) {
	test(`${method} ${path}`, async () => {
		assert.equal((await call(method, path, null, body?.())).status, 401);
		for (let i = 0; i < CALLERS.length; i++) {
			const caller = CALLERS[i];
			const res = await call(method, path, caller, body?.());
			assert.equal(res.status, expected[i], `${caller}: ${res.body.code ?? ''}`);
		}
	});
}

test('only the documented methods answer, other methods are 405', async () => {
	assert.equal((await call('DELETE', '/admin/users/manager1/permissions', 'admin', undefined)).status, 405);
	assert.equal((await call('DELETE', '/admin/roles/2/default-application', 'admin', undefined)).status, 405);
	assert.equal((await call('POST', '/admin/roles/2/permissions', 'admin', {})).status, 405);
});
