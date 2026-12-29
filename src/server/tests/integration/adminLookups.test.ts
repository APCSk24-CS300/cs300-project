import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'admin-lookups-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAdminRoleStore, FakeAdminAuditStore } = await import('../helpers/adminWorld.ts');
const { FakeAdminLookupStore } = await import('../helpers/adminLookupFake.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let lookups: InstanceType<typeof FakeAdminLookupStore>;
let server: Server, base: string;
const realError = console.error;

const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'admin-lookups-test-secret')}` });
const UNDOCUMENTED = [405, 503];

async function get(path: string, sub: string | null) {
	const res = await fetch(base + path, { headers: sub ? auth(sub) : {} });
	const body = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract('GET', path, res.status, body);
	return { status: res.status, body };
}

/** Grants or removes one permission of the manager account (read from the database on every request). */
function setManager(code: string, granted: boolean) {
	world.force('manager1', code, granted);
}

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	lookups = new FakeAdminLookupStore();
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: new WorldAccessStore(world),
		adminUserStore: new FakeAdminUserStore(world),
		adminRoleStore: new FakeAdminRoleStore(world),
		adminAuditStore: new FakeAdminAuditStore(world),
		adminLookupStore: lookups,
		quiet: true
	});
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => {
	console.error = realError;
	server.close();
});

test('semesters: newest first, name from the code, isCurrent by date', async () => {
	const res = await get('/admin/semesters', 'admin');
	assert.equal(res.status, 200);
	assert.deepEqual(res.body.data, [
		{ semesterId: '20261', code: '12026', name: 'Semester 1, 2026-2027', startDate: '2026-09-01', endDate: '2027-01-31', isCurrent: true },
		{ semesterId: '20252', code: '22025', name: 'Semester 2, 2025-2026', startDate: '2026-02-01', endDate: '2026-06-30', isCurrent: false }
	]);
	lookups.today = '2030-01-01';
	assert.deepEqual((await get('/admin/semesters', 'admin')).body.data.map((s: any) => s.isCurrent), [false, false]);
	lookups.today = '2026-12-01';
});

test('organizations: paginated by name, search, type and isActive filters', async () => {
	const all = await get('/admin/organizations', 'admin');
	assert.deepEqual(all.body.data.items.map((o: any) => o.name), ['chess club', 'Faculty of IT', 'Old Debate Club', 'Student Affairs Office']);
	assert.deepEqual(all.body.data.pagination, { page: 1, limit: 10, totalItems: 4, totalPages: 1 });
	const second = await get('/admin/organizations?limit=3&page=2', 'admin');
	assert.deepEqual(second.body.data.items.map((o: any) => o.name), ['Student Affairs Office']);
	assert.equal(second.body.data.pagination.totalPages, 2);
	assert.deepEqual((await get('/admin/organizations?search=CLUB', 'admin')).body.data.items.map((o: any) => o.id), ['2', '3']);
	assert.deepEqual((await get('/admin/organizations?type=faculty', 'admin')).body.data.items.map((o: any) => o.id), ['1']);
	assert.deepEqual((await get('/admin/organizations?isActive=false', 'admin')).body.data.items.map((o: any) => o.id), ['3']);
	const none = await get('/admin/organizations?search=zzz', 'admin');
	assert.deepEqual(none.body.data, { items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 } });
});

test('organizations: invalid query is 400 with the field', async () => {
	for (const [q, field] of [['page=0', 'page'], ['limit=500', 'limit'], ['type=bank', 'type'], ['isActive=maybe', 'isActive'], [`search=${'x'.repeat(101)}`, 'search']]) {
		const res = await get(`/admin/organizations?${q}`, 'admin');
		assert.equal(res.status, 400, q);
		assert.equal(res.body.code, 'VALIDATION_FAILED');
		assert.equal(res.body.errors[0].field, field);
	}
});

test('access: 401, 403, 405, and either permission of the pair opens the lookup on the next request', async () => {
	for (const path of ['/admin/semesters', '/admin/organizations']) {
		assert.equal((await get(path, null)).status, 401, path);
		assert.equal((await get(path, 'student1')).body.code, 'FORBIDDEN', path);
		assert.equal((await get(path, 'manager1')).status, 403, path);
		// Organizations also accept POST since 1.14.0 (specs/011: create), so an unsupported method is PUT there.
		const unsupported = await fetch(base + path, { method: path === '/admin/organizations' ? 'PUT' : 'POST', headers: auth('admin') });
		assert.equal(unsupported.status, 405, path);
		assert.equal(unsupported.headers.get('allow'), path === '/admin/organizations' ? 'GET,POST' : 'GET');
	}
	setManager('reports.view', true);
	assert.equal((await get('/admin/semesters', 'manager1')).status, 200);
	assert.equal((await get('/admin/organizations', 'manager1')).status, 200);
	setManager('reports.view', false);
	assert.equal((await get('/admin/semesters', 'manager1')).status, 403);
	setManager('criteria.manage', true);
	assert.equal((await get('/admin/semesters', 'manager1')).status, 200, 'criteria.manage alone opens semesters');
	assert.equal((await get('/admin/organizations', 'manager1')).status, 403, 'but not organizations');
	setManager('criteria.manage', false);
	setManager('users.manage', true);
	assert.equal((await get('/admin/organizations', 'manager1')).status, 200, 'users.manage alone opens organizations');
	assert.equal((await get('/admin/semesters', 'manager1')).status, 403, 'but not semesters');
	setManager('users.manage', false);
});

test('a failing data source is 503, never an empty list', async () => {
	lookups.fail = true;
	for (const path of ['/admin/semesters', '/admin/organizations']) {
		const res = await get(path, 'admin');
		assert.equal(res.status, 503, path);
		assert.equal(res.body.code, 'SERVICE_UNAVAILABLE');
		assert.equal(res.body.data, undefined);
	}
	lookups.fail = false;
	assert.equal((await get('/admin/semesters', 'admin')).status, 200);
});
