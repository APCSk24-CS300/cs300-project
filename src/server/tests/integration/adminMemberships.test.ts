import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Organization memberships assigned by an administrator (UC-29, spec 007 D-053, D-054): validated against the contract, permission
// users.manage only, one audit entry per change, and the manager scope follows on the very next request.
process.env.JWT_SECRET = 'admin-memberships-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld } = await import('../helpers/managerWorld.ts');
const { FakeOrgMemberStore } = await import('../helpers/orgMemberFake.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof ManagerWorld>;
let store: InstanceType<typeof FakeOrgMemberStore>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'admin-memberships-test-secret')}` });
const UNDOCUMENTED = [405, 415, 503];

async function call(method: string, path: string, sub: string | null, body?: unknown) {
	const res = await fetch(base + path, {
		method, headers: { ...(sub ? auth(sub) : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body)
	});
	const json = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract(method, path, res.status, json);
	return { status: res.status, body: json };
}
const ASSIGN = (userId: string, scopeLevel: string, extra: object = {}) => ({ userId, responsibility: 'Runs the activities', startsAt: '2026-12-01T08:00:00+07:00', scopeLevel, ...extra });
const END = { endsAt: '2026-12-02T08:00:00+07:00', reason: 'Left the club' };
const scopeOf = async (sub: string) => (await fetch(`${base}/manager/organizations`, { headers: auth(sub) }).then(r => r.json()) as any).data.items.map((o: any) => o.organizationId);

before(() => { console.error = () => {}; });
beforeEach(() => {
	world = ManagerWorld.default();
	store = new FakeOrgMemberStore(world);
	server?.close();
	server = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), adminOrganizationMemberStore: store,
		managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, quiet: true
	} as any).listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

test('assign: 201 with the membership, and the manager has the scope on the next request', async () => {
	assert.deepEqual(await scopeOf('M3'), []);
	const res = await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('M3', 'club'));
	assert.equal(res.status, 201);
	assert.equal(res.body.data.userId, 'M3');
	assert.equal(res.body.data.scopeLevel, 'club');
	assert.equal(res.body.data.userFullName, 'Manager Three');
	assert.equal(res.body.data.organization.parentOrganizationId, '1', 'the parent is read only and comes with the organization');
	assert.equal(res.body.data.isActive, true);
	assert.deepEqual(await scopeOf('M3'), ['3']);
	const faculty = await call('POST', '/admin/organizations/1/members', 'ADMIN', ASSIGN('M3', 'faculty'));
	assert.equal(faculty.status, 201);
	assert.deepEqual(await scopeOf('M3'), ['1', '3'], 'the faculty membership adds the clubs below it');
});

test('a scope level that does not match the organization type is 400 VALIDATION_FAILED on scopeLevel; nothing is stored', async () => {
	for (const [org, level] of [['3', 'faculty'], ['3', 'office'], ['1', 'club'], ['1', 'office'], ['10', 'club'], ['10', 'faculty']] as const) {
		const res = await call('POST', `/admin/organizations/${org}/members`, 'ADMIN', ASSIGN('M3', level));
		assert.equal(res.status, 400, `${org} ${level}`);
		assert.equal(res.body.code, 'VALIDATION_FAILED');
		assert.equal(res.body.errors[0].field, 'scopeLevel');
	}
	assert.equal(store.rows.length, 0);
	assert.equal((await call('POST', '/admin/organizations/10/members', 'ADMIN', ASSIGN('M3', 'office'))).status, 201, 'the office takes office');
});

test('validation: missing or invalid fields, a student, an unknown account, an unknown organization, a second active membership', async () => {
	const bad = await call('POST', '/admin/organizations/3/members', 'ADMIN', { userId: '', responsibility: ' ', startsAt: 'tomorrow', scopeLevel: 'everything' });
	assert.equal(bad.status, 400);
	assert.deepEqual(bad.body.errors.map((e: any) => e.field).sort(), ['responsibility', 'scopeLevel', 'startsAt', 'userId']);
	assert.equal((await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('M3', 'club', { startsAt: '2026-12-01T08:00:00' }))).status, 400, 'a time zone is required');
	const student = await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('S1', 'club'));
	assert.equal(student.status, 400);
	assert.equal(student.body.code, 'ROLE_POLICY_VIOLATION');
	const unknown = await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('NOBODY', 'club'));
	assert.equal(unknown.status, 400);
	assert.equal(unknown.body.errors[0].field, 'userId');
	assert.equal((await call('POST', '/admin/organizations/999/members', 'ADMIN', ASSIGN('M3', 'club'))).status, 404);
	assert.equal((await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('M3', 'club'))).status, 201);
	const dup = await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('M3', 'club'));
	assert.equal(dup.status, 409);
	assert.equal(dup.body.code, 'DUPLICATE_VALUE');
});

test('list: paged, active by default, includeEnded adds history, 404 and 400', async () => {
	for (const u of ['M3', 'MC']) await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN(u, 'club'));
	const all = await call('GET', '/admin/organizations/3/members', 'ADMIN');
	assert.equal(all.status, 200);
	assert.deepEqual(all.body.data.items.map((m: any) => m.userId), ['M3', 'MC']);
	assert.equal(all.body.data.pagination.totalItems, 2);
	const paged = await call('GET', '/admin/organizations/3/members?page=2&limit=1', 'ADMIN');
	assert.deepEqual(paged.body.data.items.map((m: any) => m.userId), ['MC']);
	const id = all.body.data.items[0].membershipId;
	assert.equal((await call('PATCH', `/admin/organizations/3/members/${id}`, 'ADMIN', END)).status, 200);
	assert.deepEqual((await call('GET', '/admin/organizations/3/members', 'ADMIN')).body.data.items.map((m: any) => m.userId), ['MC']);
	const withEnded = await call('GET', '/admin/organizations/3/members?includeEnded=true', 'ADMIN');
	assert.deepEqual(withEnded.body.data.items.map((m: any) => [m.userId, m.isActive]), [['MC', true], ['M3', false]], 'ended memberships come last');
	assert.equal((await call('GET', '/admin/organizations/999/members', 'ADMIN')).status, 404);
	assert.equal((await call('GET', '/admin/organizations/3/members?includeEnded=maybe', 'ADMIN')).status, 400);
	assert.equal((await call('GET', '/admin/organizations/3/members?limit=0', 'ADMIN')).status, 400);
});

test('end: 200, the scope is gone on the next request, a second end is 409, a bad end time is 400, another organization is 404', async () => {
	const created = await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('M3', 'club'));
	const id = created.body.data.membershipId;
	assert.deepEqual(await scopeOf('M3'), ['3']);
	assert.equal((await call('PATCH', `/admin/organizations/1/members/${id}`, 'ADMIN', END)).status, 404, 'the membership is not in this organization');
	assert.equal((await call('PATCH', `/admin/organizations/3/members/${id}`, 'ADMIN', { endsAt: '2026-11-01T00:00:00Z', reason: 'x' })).status, 400, 'before the start');
	assert.equal((await call('PATCH', `/admin/organizations/3/members/${id}`, 'ADMIN', { endsAt: END.endsAt })).status, 400, 'a reason is required');
	const ended = await call('PATCH', `/admin/organizations/3/members/${id}`, 'ADMIN', END);
	assert.equal(ended.status, 200);
	assert.equal(ended.body.data.endsAt !== null, true);
	assert.deepEqual(await scopeOf('M3'), [], 'an ended membership grants nothing from the next request');
	const again = await call('PATCH', `/admin/organizations/3/members/${id}`, 'ADMIN', END);
	assert.equal(again.status, 409);
	assert.equal(again.body.code, 'INVALID_STATE');
	assert.equal((await call('PATCH', '/admin/organizations/3/members/9999', 'ADMIN', END)).status, 404);
	assert.equal((await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('M3', 'club'))).status, 201, 'after ending, the manager can be assigned again');
});

test('audit: organization.member_assign and organization.member_end, with the actor and the reason', async () => {
	const id = (await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('M3', 'club'))).body.data.membershipId;
	await call('PATCH', `/admin/organizations/3/members/${id}`, 'ADMIN', END);
	const assign = world.audit.find(a => a.action === 'organization.member_assign')!;
	assert.equal(assign.actorUserId, 'ADMIN');
	assert.equal(assign.entityId, id);
	assert.deepEqual(assign.after, { organizationId: '3', userId: 'M3', scopeLevel: 'club' });
	const end = world.audit.find(a => a.action === 'organization.member_end')!;
	assert.equal(end.reason, 'Left the club');
	assert.equal(world.audit.filter(a => a.action.startsWith('organization.member_')).length, 2);
});

test('access: users.manage only (401, 403 for managers and students), 405, 415, and a store failure is 503', async () => {
	const paths: [string, string, unknown][] = [['GET', '/admin/organizations/3/members', undefined], ['POST', '/admin/organizations/3/members', ASSIGN('M3', 'club')], ['PATCH', '/admin/organizations/3/members/100', END]];
	for (const [method, path, body] of paths) {
		assert.equal((await call(method, path, null, body)).status, 401, `${method} without a token`);
		for (const who of ['M1', 'MO', 'S1']) assert.equal((await call(method, path, who, body)).status, 403, `${method} as ${who}`);
	}
	assert.equal((await call('DELETE', '/admin/organizations/3/members', 'ADMIN')).status, 405);
	assert.equal((await call('POST', '/admin/organizations/3/members', 'ADMIN', ASSIGN('M3', 'club'))).status, 201);
	const wrongType = await fetch(`${base}/admin/organizations/3/members`, { method: 'POST', headers: { ...auth('ADMIN'), 'Content-Type': 'text/plain' }, body: 'x' });
	assert.equal(wrongType.status, 415);
	store.fail = true;
	assert.equal((await call('GET', '/admin/organizations/3/members', 'ADMIN')).status, 503);
});
