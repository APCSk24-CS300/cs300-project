import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'admin-imports-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAdminRoleStore, FakeAdminAuditStore, FakeAdminImportStore } = await import('../helpers/adminWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let server: Server, base: string;
const realError = console.error;

const sample = (name: string) => readFileSync(new URL(`../../../specs/006-system-admin/samples/${name}`, import.meta.url));
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'admin-imports-test-secret')}` });
const jsonAuth = (sub: string) => ({ ...auth(sub), 'Content-Type': 'application/json' });
const UNDOCUMENTED = [405, 415, 503];

async function finish(method: string, path: string, res: Response) {
	const body = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract(method, path, res.status, body);
	return { status: res.status, body };
}

async function upload(sub: string, resource: string | null, file: { name: string, data: Buffer } | null) {
	const form = new FormData();
	if (resource !== null) form.append('resource', resource);
	if (file) form.append('file', new Blob([new Uint8Array(file.data)]), file.name);
	return finish('POST', '/admin/imports', await fetch(`${base}/admin/imports`, { method: 'POST', headers: auth(sub), body: form }));
}

async function call(method: string, path: string, sub: string, body?: unknown) {
	const res = await fetch(base + path, { method, headers: body === undefined ? auth(sub) : jsonAuth(sub), body: body === undefined ? undefined : JSON.stringify(body) });
	return finish(method, path, res);
}

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	const users = new FakeAdminUserStore(world);
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: new WorldAccessStore(world),
		adminUserStore: users,
		adminRoleStore: new FakeAdminRoleStore(world),
		adminAuditStore: new FakeAdminAuditStore(world),
		adminImportStore: new FakeAdminImportStore(world, users),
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
	world.now = () => Date.now();
});

test('validate: 201 with a row result per line and nothing saved yet', async () => {
	const res = await upload('admin', 'users', { name: 'users-mixed.csv', data: sample('users-mixed.csv') });
	assert.equal(res.status, 201);
	const s = res.body.data;
	assert.equal(s.status, 'validated');
	assert.equal(s.fileName, 'users-mixed.csv');
	assert.deepEqual([s.totalRows, s.validRows, s.invalidRows], [6, 2, 4]);
	assert.equal(s.rows[2].errors[0].code, 'DUPLICATE_VALUE');
	assert.equal(s.rows[3].errors[0].code, 'UNKNOWN_FACULTY');
	assert.equal(s.rows[4].errors[0].code, 'INVALID_ROLE');
	assert.equal(s.rows[5].errors[0].code, 'REQUIRED');
	assert.equal(s.result, null);
	assert.equal(world.users.size, 5);
	assert.equal(world.audit.length, 0);
});

test('validate: an XLSX user-role file works the same way', async () => {
	world.users.get('student1')!.email = 'student1@example.com';
	world.users.get('student2')!.email = 'student2@example.com';
	const res = await upload('admin', 'user-role', { name: 'user-role.xlsx', data: sample('user-role.xlsx') });
	assert.equal(res.status, 201);
	assert.deepEqual(res.body.data.rows.map((r: any) => r.status), ['valid', 'valid', 'invalid', 'invalid']);
});

test('validate: unreadable, empty and unsupported files and bad forms are 400', async () => {
	const pdf = await upload('admin', 'users', { name: 'not-a-table.pdf', data: sample('not-a-table.pdf') });
	assert.equal(pdf.status, 400);
	assert.equal(pdf.body.code, 'UNSUPPORTED_FILE');
	assert.equal((await upload('admin', 'users', { name: 'empty.csv', data: Buffer.alloc(0) })).body.code, 'UNSUPPORTED_FILE');
	assert.equal((await upload('admin', 'users', { name: 'wrong-columns.csv', data: sample('categories.csv') })).body.code, 'UNSUPPORTED_FILE');
	assert.equal((await upload('admin', null, { name: 'users-valid.csv', data: sample('users-valid.csv') })).status, 400);
	assert.equal((await upload('admin', 'users', null)).status, 400);
	assert.equal((await upload('admin', 'activities', { name: 'users-valid.csv', data: sample('users-valid.csv') })).body.code, 'VALIDATION_FAILED');
	const json = await fetch(`${base}/admin/imports`, { method: 'POST', headers: jsonAuth('admin'), body: '{}' });
	assert.equal(json.status, 400);
});

test('access: 401 without a token, 403 without the permission of the resource, 405 for other methods', async () => {
	const noToken = await fetch(`${base}/admin/imports`, { method: 'POST', body: new FormData() });
	assert.equal(noToken.status, 401);
	assert.equal((await upload('student1', 'users', { name: 'users-valid.csv', data: sample('users-valid.csv') })).status, 403);
	assert.equal((await upload('manager1', 'user-role', { name: 'user-role.xlsx', data: sample('user-role.xlsx') })).status, 403);
	assert.equal(world.imports.size, 0);
	const wrong = await fetch(`${base}/admin/imports`, { method: 'GET', headers: auth('admin') });
	assert.equal(wrong.status, 405);
	assert.equal(wrong.headers.get('allow'), 'POST');
});

test('configuration imports are not available yet and are refused for this build', async () => {
	const res = await upload('admin', 'score-criteria', { name: 'criteria-conflict.csv', data: sample('criteria-conflict.csv') });
	assert.equal(res.status, 400);
	assert.equal(res.body.errors[0].field, 'resource');
});

test('get and cancel: cancel changes nothing, a cancelled import cannot be confirmed', async () => {
	const { body } = await upload('admin', 'users', { name: 'users-valid.csv', data: sample('users-valid.csv') });
	const id = body.data.id;
	assert.equal((await call('GET', `/admin/imports/${id}`, 'admin')).body.data.id, id);
	assert.equal((await call('GET', `/admin/imports/${id}`, 'manager1')).status, 403);
	assert.equal((await call('GET', '/admin/imports/import-999', 'admin')).status, 404);
	const cancelled = await call('DELETE', `/admin/imports/${id}`, 'admin');
	assert.equal(cancelled.status, 200);
	assert.equal(world.users.size, 5);
	assert.equal((await call('GET', `/admin/imports/${id}`, 'admin')).body.data.status, 'cancelled');
	const confirm = await call('POST', `/admin/imports/${id}/confirm`, 'admin');
	assert.equal(confirm.status, 409);
	assert.equal(confirm.body.code, 'IMPORT_EXPIRED');
});

test('confirm: valid rows only, passwords once, a repeated confirm changes nothing, cancel after confirm is 409', async () => {
	const { body } = await upload('admin', 'users', { name: 'users-mixed.csv', data: sample('users-mixed.csv') });
	const id = body.data.id;
	const done = await call('POST', `/admin/imports/${id}/confirm`, 'admin');
	assert.equal(done.status, 200);
	assert.equal(done.body.data.status, 'confirmed');
	assert.deepEqual([done.body.data.result.created, done.body.data.result.updated, done.body.data.result.skipped], [2, 0, 4]);
	assert.equal(done.body.data.result.credentials.length, 2);
	assert.equal(world.users.size, 7);
	assert.equal(world.audit.filter(a => a.action === 'user.create').length, 2);

	const repeat = await call('POST', `/admin/imports/${id}/confirm`, 'admin');
	assert.equal(repeat.status, 200);
	assert.equal(repeat.body.data.result.credentials, undefined);
	assert.equal(world.users.size, 7);

	const late = await call('DELETE', `/admin/imports/${id}`, 'admin');
	assert.equal(late.status, 409);
	assert.equal(late.body.code, 'INVALID_STATE');
	assert.equal((await call('POST', `/admin/imports/${id}/confirm`, 'manager1')).status, 403);
});

test('an expired import is 409 IMPORT_EXPIRED and nothing is applied', async () => {
	const { body } = await upload('admin', 'users', { name: 'users-valid.csv', data: sample('users-valid.csv') });
	const start = Date.now();
	world.now = () => start + 61 * 60_000;
	const res = await call('POST', `/admin/imports/${body.data.id}/confirm`, 'admin');
	assert.equal(res.status, 409);
	assert.equal(res.body.code, 'IMPORT_EXPIRED');
	assert.equal(world.users.size, 5);
});

test('recovery from a lost confirm response: a new temporary password can be issued for each created account', async () => {
	const { body } = await upload('admin', 'users', { name: 'users-valid.csv', data: sample('users-valid.csv') });
	const confirmed = await call('POST', `/admin/imports/${body.data.id}/confirm`, 'admin');
	const first = confirmed.body.data.result.credentials[0];
	const oldHash = world.users.get(first.userId)!.passwordHash;
	world.users.get(first.userId)!.mustChangePassword = false;

	const noReason = await call('POST', `/admin/users/${first.userId}/temporary-password`, 'admin', {});
	assert.equal(noReason.status, 400);
	const fresh = await call('POST', `/admin/users/${first.userId}/temporary-password`, 'admin', { reason: 'Response was lost' });
	assert.equal(fresh.status, 200);
	assert.match(fresh.body.data.temporaryPassword, /^KHTN@[A-Z]+\d{4}$/);
	const row = world.users.get(first.userId)!;
	assert.notEqual(row.passwordHash, oldHash);
	assert.equal(row.mustChangePassword, true);
	assert.ok(!row.passwordHash.includes(fresh.body.data.temporaryPassword));
	const entry = world.audit.find(a => a.action === 'user.password.reissue')!;
	assert.equal(entry.reason, 'Response was lost');
	assert.ok(!JSON.stringify(entry).includes(fresh.body.data.temporaryPassword));

	world.users.get(first.userId)!.active = false;
	assert.equal((await call('POST', `/admin/users/${first.userId}/temporary-password`, 'admin', { reason: 'x' })).status, 409);
	assert.equal((await call('POST', '/admin/users/nobody/temporary-password', 'admin', { reason: 'x' })).status, 404);
	assert.equal((await call('POST', `/admin/users/${first.userId}/temporary-password`, 'manager1', { reason: 'x' })).status, 403);
});
