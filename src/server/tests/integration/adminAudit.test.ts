import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'admin-audit-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAdminRoleStore, FakeAdminAuditStore } = await import('../helpers/adminWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let server: Server, base: string;
const realError = console.error;

const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'admin-audit-test-secret')}` });
const jsonAuth = (sub: string) => ({ ...auth(sub), 'Content-Type': 'application/json' });

async function call(method: string, path: string, init: { headers?: Record<string, string>, body?: unknown } = {}) {
	const res = await fetch(base + path, { method, headers: init.headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
	const body = await res.json() as any;
	if (res.status !== 405) assertMatchesContract(method, path, res.status, body);
	return { status: res.status, body };
}

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: new WorldAccessStore(world),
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
	Object.assign(world, FakeAdminWorld.default());
});

async function makeChanges() {
	await call('PUT', '/admin/users/student1/role', { headers: jsonAuth('admin'), body: { role: 'manager', reason: 'Promoted' } });
	await call('PATCH', '/admin/users/student2/status', { headers: jsonAuth('admin2'), body: { status: 'inactive', reason: 'Withdrew' } });
	await call('PUT', '/admin/roles/2/permissions', { headers: jsonAuth('admin'), body: { permissionIds: ['900', '923'], reason: 'Reports for managers' } });
}

test('every change is listed newest first with who, what, when, why and before and after', async () => {
	await makeChanges();
	const list = await call('GET', '/admin/audit-logs', { headers: auth('admin') });
	assert.equal(list.status, 200);
	assert.deepEqual(list.body.data.items.map((e: any) => e.action), ['role.permissions.replace', 'user.status.update', 'user.role.update']);
	const roleEntry = list.body.data.items[2];
	assert.equal(roleEntry.actor.id, 'admin');
	assert.equal(roleEntry.entityType, 'User');
	assert.equal(roleEntry.entityId, 'student1');
	assert.equal(roleEntry.reason, 'Promoted');
	assert.deepEqual(roleEntry.beforeValues, { role: 'student', permissions: ['ai.chat', 'registration.create'] });
	assert.deepEqual(roleEntry.afterValues, { role: 'manager', permissions: ['activity.manage', 'ai.chat'] });
	assert.ok(!Number.isNaN(Date.parse(roleEntry.occurredAt)));
	assert.deepEqual(list.body.data.items[0].afterValues.permissions, ['activity.reports.view', 'ai.chat']);
});

test('filters by actor, action, entity and date; pagination', async () => {
	await makeChanges();
	assert.equal((await call('GET', '/admin/audit-logs?actorId=admin2', { headers: auth('admin') })).body.data.items.length, 1);
	assert.equal((await call('GET', '/admin/audit-logs?action=user.role.update', { headers: auth('admin') })).body.data.items.length, 1);
	assert.equal((await call('GET', '/admin/audit-logs?entityType=Role&entityId=2', { headers: auth('admin') })).body.data.items.length, 1);
	assert.equal((await call('GET', '/admin/audit-logs?from=2099-01-01', { headers: auth('admin') })).body.data.items.length, 0);
	const first = await call('GET', '/admin/audit-logs?limit=2&page=1', { headers: auth('admin') });
	assert.equal(first.body.data.items.length, 2);
	assert.equal(first.body.data.pagination.totalItems, 3);
	assert.equal((await call('GET', '/admin/audit-logs?limit=2&page=2', { headers: auth('admin') })).body.data.items.length, 1);
});

test('an end date before the start date, and a malformed date, are 400', async () => {
	for (const q of ['from=2026-12-02&to=2026-12-01', 'from=yesterday', 'to=2026-13']) {
		const r = await call('GET', `/admin/audit-logs?${q}`, { headers: auth('admin') });
		assert.equal(r.status, 400, q);
		assert.equal(r.body.code, 'VALIDATION_FAILED');
	}
});

test('reading needs audit.read, and nothing can write or delete entries', async () => {
	assert.equal((await call('GET', '/admin/audit-logs')).status, 401);
	assert.equal((await call('GET', '/admin/audit-logs', { headers: auth('student1') })).status, 403);
	assert.equal((await call('GET', '/admin/audit-logs', { headers: auth('manager1') })).status, 403);
	for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
		assert.equal((await call(method, '/admin/audit-logs', { headers: jsonAuth('admin'), body: {} })).status, 405, method);
	}
	// there is no per-entry route at all, so nothing can address one entry
	assert.equal((await fetch(`${base}/admin/audit-logs/1`, { method: 'DELETE', headers: auth('admin') })).status, 404);
});
