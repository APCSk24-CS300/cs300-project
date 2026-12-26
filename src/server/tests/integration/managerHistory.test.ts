import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// The change history of an activity (spec 007 FR-056 to FR-058, D-099, D-100). IT Club (3) is below Faculty of IT (1), below the office (10).
process.env.JWT_SECRET = 'manager-history-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, publicationFixture } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof ManagerWorld>;
let access: ReturnType<InstanceType<typeof ManagerWorld>['accessStore']>;
let server: Server, base: string;
const realError = console.error;
const token = (sub: string) => `Bearer ${jwt.sign({ sub }, 'manager-history-test-secret')}`;

before(() => {
	console.error = () => {};
	world = ManagerWorld.default();
	access = world.accessStore();
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: access, managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, quiet: true });
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });
beforeEach(() => { world.failStore = false; Object.assign(world, ManagerWorld.default()); world.links.add('MF|ACT-CLUBA'); });

async function call(who: string | null, method: string, path: string, body?: unknown, version = 1) {
	const res = await fetch(base + path, {
		method, headers: { ...(who ? { Authorization: token(who) } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json', 'If-Match': `"${version}"` } : {}) },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const text = await res.text();
	const parsed = text ? JSON.parse(text) : null;
	if (res.status !== 405) assertMatchesContract(method, path, res.status, parsed);
	return { status: res.status, body: parsed as any };
}
const history = (who: string | null, id = 'ACT-CLUBA', query = '') => call(who, 'GET', `/manager/activities/${id}/history${query}`);

test('faculty and office changes of a club activity are marked, and the club manager reads them all, newest first', async () => {
	assert.equal((await call('MC', 'PATCH', '/manager/activities/ACT-CLUBA', { title: 'By the club' }, 1)).status, 200);
	assert.equal((await call('MF', 'PATCH', '/manager/activities/ACT-CLUBA', { title: 'By the faculty' }, 2)).status, 200);
	assert.equal((await call('MO', 'POST', '/manager/activities/ACT-CLUBA/announcements', { title: 'From the office', message: 'Hello' })).status, 201);
	assert.equal((await call('MO', 'POST', '/manager/activities/ACT-CLUBA/transitions', { to: 'cancelled' }, 3)).status, 200);

	const out = await history('MC');
	assert.equal(out.status, 200);
	const items = out.body.data.items;
	assert.deepEqual(items.map((i: any) => [i.action, i.actorName, i.actorScope, i.actorOrganizationName]), [
		['activity.transition', 'Name of MO', 'office', 'Student Affairs Office'],
		['announcement.publish', 'Name of MO', 'office', 'Student Affairs Office'],
		['activity.update', 'Name of MF', 'faculty', 'Faculty of Information Technology'],
		['activity.update', 'Name of MC', null, 'IT Club']
	]);
	assert.ok(items.every((i: any) => i.owningOrganizationName === 'IT Club' && !Number.isNaN(Date.parse(i.occurredAt))));
	assert.deepEqual(items[2].changes, [{ field: 'title', before: 'By the club', after: 'By the faculty' }]);
	assert.deepEqual(items[0].changes, [{ field: 'status', before: 'published', after: 'cancelled' }]);
	assert.deepEqual(items[1].changes, [{ field: 'title', before: null, after: 'From the office' }]);
});

test('publishing a club draft from the faculty is marked; creating it from the faculty is too', async () => {
	const created = await call('MF', 'POST', '/manager/activities', {
		title: 'Club draft', description: 'A day', organizationId: '3', categoryId: '1', semesterId: '20261', registrationOpensAt: '2026-12-01T01:00:00.000Z', registrationClosesAt: '2026-12-10T01:00:00.000Z',
		sessions: [{ startsAt: '2026-12-16T09:00:00+07:00', endsAt: '2026-12-16T12:00:00+07:00', accessMode: 'offline', location: 'Hall A' }]
	});
	assert.equal(created.status, 201);
	const id = created.body.data.activityId;
	// Creation links the creator. Exercise the unassigned case before restoring that link.
	assert.ok(world.links.delete(`MF|${id}`));
	assert.equal((await call('MF', 'POST', `/manager/activities/${id}/publish`, publicationFixture, 1)).status, 403);
	world.links.add(`MF|${id}`);
	const published = await call('MF', 'POST', `/manager/activities/${id}/publish`, publicationFixture, 1);
	assert.equal(published.status, 200, JSON.stringify(published.body));
	const items = (await history('MC', id)).body.data.items;
	assert.deepEqual(items.map((i: any) => [i.action, i.actorScope]), [['activity.publish', 'faculty'], ['activity.create', 'faculty']]);
});

test('a change in the own scope carries no parent marker: the faculty on its own activity, the club on its own', async () => {
	await call('M1', 'PATCH', '/manager/activities/ACT-1', { title: 'Faculty edit' }, 1);
	await call('MC', 'PATCH', '/manager/activities/ACT-CLUBA', { title: 'Club edit' }, 1);
	assert.equal((await history('M1', 'ACT-1')).body.data.items[0].actorScope, null);
	assert.equal((await history('MC')).body.data.items[0].actorScope, null);
});

test('who may read: the scope decides; outside it is 404 like an unknown id, refusals are not listed as changes', async () => {
	assert.equal((await history('MF')).status, 200);
	assert.equal((await history('MO', 'ACT-CLUBB')).status, 200);
	for (const [who, id] of [['MC', 'ACT-1'], ['MC', 'ACT-CLUBB'], ['M4', 'ACT-CLUBA'], ['M3', 'ACT-1'], ['MC', 'ACT-NOPE']]) {
		const out = await history(who!, id!);
		assert.equal(out.status, 404, `${who} ${id}`);
		assert.equal(out.body.code, 'NOT_FOUND');
	}
	assert.ok(world.audit.some(a => a.action === 'access_denied' && a.actorUserId === 'MC' && a.entityId === 'ACT-1'));
	assert.deepEqual((await history('M1', 'ACT-1')).body.data.items, [], 'nothing has changed yet; the refused attempts are not listed');
});

test('401 without a token, 403 for a student, an administrator or a manager without activity.manage, 405 for a write', async () => {
	assert.equal((await history(null)).status, 401);
	assert.equal((await history('S1')).status, 403);
	assert.equal((await history('ADMIN')).status, 403);
	const saved = access.accounts.MC!.permissions;
	access.accounts.MC!.permissions = [];
	assert.equal((await history('MC')).status, 403);
	access.accounts.MC!.permissions = saved;
	assert.equal((await call('MC', 'POST', '/manager/activities/ACT-CLUBA/history', {})).status, 405);
});

test('empty history, paging, a bad page, and a failing read', async () => {
	assert.deepEqual((await history('MC')).body.data.pagination.totalItems, 0);
	for (let i = 1; i <= 3; i++) await call('MC', 'PATCH', '/manager/activities/ACT-CLUBA', { title: `Edit ${i}` }, i);
	const second = await history('MC', 'ACT-CLUBA', '?page=2&limit=2');
	assert.equal(second.body.data.items.length, 1);
	assert.deepEqual(second.body.data.pagination, { page: 2, limit: 2, totalItems: 3, totalPages: 2 });
	assert.equal((await history('MC', 'ACT-CLUBA', '?limit=0')).status, 400);
	world.failStore = true;
	const failed = await history('MC');
	assert.equal(failed.status, 503);
	assert.equal(failed.body.code, 'SERVICE_UNAVAILABLE');
});
