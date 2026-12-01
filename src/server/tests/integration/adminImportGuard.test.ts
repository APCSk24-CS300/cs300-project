import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// D-015: a manager's activity-import session lives in the shared ImportSession table, but the administration import must refuse it on
// every operation (403, not 404), for an administrator and for anyone else, while its own resources keep working.
process.env.JWT_SECRET = 'admin-import-guard-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAdminRoleStore, FakeAdminAuditStore, FakeAdminImportStore } = await import('../helpers/adminWorld.ts');
const { FakeAdminConfigStore } = await import('../helpers/adminConfigFake.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'admin-import-guard-test-secret')}` });

function session(id: string, resource: string) {
	world.imports.set(id, {
		id, resource: resource as never, status: 'validated', rawStatus: 'validated', fileName: 'x.csv', totalRows: 0, validRows: 0, invalidRows: 0, rows: [], result: null,
		impact: { affectedSemesters: [], affectedRecords: 0 }, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
		createdByUserId: 'manager1', expires: Date.now() + 3_600_000
	} as never);
}

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	const users = new FakeAdminUserStore(world);
	const config = new FakeAdminConfigStore(world);
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: new WorldAccessStore(world), adminUserStore: users, adminRoleStore: new FakeAdminRoleStore(world),
		adminAuditStore: new FakeAdminAuditStore(world), adminConfigStore: config, adminImportStore: new FakeAdminImportStore(world, users, config), quiet: true
	});
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
	session('00000000-0000-4000-8000-0000000000a1', 'activities');
	session('00000000-0000-4000-8000-0000000000b1', 'users');
});
after(() => { console.error = realError; server.close(); });

const ACTIVITIES = '00000000-0000-4000-8000-0000000000a1';
const USERS = '00000000-0000-4000-8000-0000000000b1';
const call = async (method: string, path: string, sub: string) => {
	const res = await fetch(base + path, { method, headers: auth(sub) });
	return { status: res.status, body: await res.json() as any };
};

test('an administrator is refused (403) on GET, confirm and DELETE of an activities session', async () => {
	for (const [method, path] of [['GET', `/admin/imports/${ACTIVITIES}`], ['POST', `/admin/imports/${ACTIVITIES}/confirm`], ['DELETE', `/admin/imports/${ACTIVITIES}`]] as const) {
		const out = await call(method, path, 'admin');
		assert.equal(out.status, 403, `${method} ${path}`);
		assert.equal(out.body.code, 'FORBIDDEN');
	}
	assert.equal(world.imports.get(ACTIVITIES)!.rawStatus, 'validated', 'nothing was cancelled or confirmed');
});

test('uploading the activities resource through the administration import is still refused as an unknown resource, and stores nothing', async () => {
	const before = world.imports.size;
	for (const who of ['admin', 'manager1']) {
		const form = new FormData();
		form.append('resource', 'activities');
		form.append('file', new Blob(['title,organizationid\nA,1\n']), 'x.csv');
		const res = await fetch(`${base}/admin/imports`, { method: 'POST', headers: auth(who), body: form });
		assert.equal(res.status, 400, who);
		assert.equal(((await res.json()) as { code: string }).code, 'VALIDATION_FAILED');
	}
	assert.equal(world.imports.size, before);
});

test('the administration import keeps working for its own resources and keeps answering 404 for an unknown session', async () => {
	assert.equal((await call('GET', `/admin/imports/${USERS}`, 'admin')).status, 200);
	assert.equal((await call('GET', '/admin/imports/00000000-0000-4000-8000-0000000000ff', 'admin')).status, 404);
	assert.equal((await call('GET', `/admin/imports/${USERS}`, 'student1')).status, 403);
});
