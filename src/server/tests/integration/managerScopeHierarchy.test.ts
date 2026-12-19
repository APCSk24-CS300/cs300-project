import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Scope by the organization tree (spec 007, D-055, D-057, D-062): a club manager covers the club, a faculty manager the faculty and the clubs
// below it, the office everything. Reads need the activity's organization in scope; writes also need the ActivityManage link, except the office.
// A change from a parent scope is marked `actorScope` faculty or office in the audit row (D-099). The scope is read on every request.
process.env.JWT_SECRET = 'manager-hierarchy-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, ManagerReportFake } = await import('../helpers/managerWorld.ts');

let world: InstanceType<typeof ManagerWorld>;
let server: Server, base: string;
const realError = console.error;
const token = (sub: string) => `Bearer ${jwt.sign({ sub }, 'manager-hierarchy-test-secret')}`;

before(() => {
	console.error = () => {};
	world = ManagerWorld.default();
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, managerReportStore: new ManagerReportFake(world), quiet: true } as any);
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });
beforeEach(() => { Object.assign(world, ManagerWorld.default()); });

const call = (who: string, method: string, path: string, body?: unknown) => fetch(base + path, {
	method, headers: { Authorization: token(who), ...(body !== undefined ? { 'Content-Type': 'application/json', 'If-Match': '"1"' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body)
});
const edit = (who: string, id: string) => call(who, 'PATCH', `/manager/activities/${id}`, { title: `Edited by ${who}` });

test('club manager: reads and writes the own club only', async () => {
	assert.equal((await call('MC', 'GET', '/manager/activities/ACT-CLUBA')).status, 200);
	assert.equal((await edit('MC', 'ACT-CLUBA')).status, 200, 'linked to ACT-CLUBA');
	for (const other of ['ACT-1', 'ACT-OTHER', 'ACT-CLUBB', 'ACT-FACB']) {
		assert.equal((await call('MC', 'GET', `/manager/activities/${other}`)).status, 404, `read ${other}`);
		assert.equal((await edit('MC', other)).status, 404, `write ${other}`);
	}
	const list = await (await call('MC', 'GET', '/manager/activities')).json() as any;
	assert.deepEqual(list.data.items.map((a: any) => a.activityId), ['ACT-CLUBA']);
});

test('faculty manager: reads the faculty and its clubs, writes only where linked, nothing in another faculty', async () => {
	assert.equal((await call('MF', 'GET', '/manager/activities/ACT-CLUBA')).status, 200, 'a club below the faculty');
	assert.equal((await call('MF', 'GET', '/manager/activities/ACT-1')).status, 200, 'the faculty itself');
	assert.equal((await edit('MF', 'ACT-CLUBA')).status, 403, 'in scope but not linked');
	assert.equal((await edit('MF', 'ACT-1')).status, 403, 'in scope but not linked');
	for (const other of ['ACT-OTHER', 'ACT-CLUBB', 'ACT-FACB']) {
		assert.equal((await call('MF', 'GET', `/manager/activities/${other}`)).status, 404, `read ${other}`);
		assert.equal((await edit('MF', other)).status, 404, `write ${other}`);
	}
	world.links.add('MF|ACT-CLUBA');
	assert.equal((await edit('MF', 'ACT-CLUBA')).status, 200, 'linked: allowed');
	const list = await (await call('MF', 'GET', '/manager/activities?limit=100')).json() as any;
	assert.ok(list.data.items.some((a: any) => a.activityId === 'ACT-CLUBA'));
	assert.ok(!list.data.items.some((a: any) => ['ACT-OTHER', 'ACT-CLUBB', 'ACT-FACB'].includes(a.activityId)));
});

test('office manager: reads and writes every activity without a link; the write is marked with the office scope in the audit row', async () => {
	for (const id of ['ACT-1', 'ACT-CLUBA', 'ACT-CLUBB', 'ACT-OTHER', 'ACT-FACB']) {
		assert.equal((await call('MO', 'GET', `/manager/activities/${id}`)).status, 200, `read ${id}`);
	}
	assert.equal((await edit('MO', 'ACT-CLUBA')).status, 200);
	const entry = world.audit.find(a => a.action === 'activity.update' && a.entityId === 'ACT-CLUBA')!;
	assert.equal(entry.actorUserId, 'MO');
	assert.deepEqual(entry.after, { title: 'Edited by MO', actorScope: 'office', actorOrganizationId: '10', actorOrganizationName: 'Student Affairs Office', owningOrganizationId: '3', owningOrganizationName: 'IT Club' });
	const list = await (await call('MO', 'GET', '/manager/activities?limit=100')).json() as any;
	assert.ok(list.data.items.every((a: any) => a.canManage === true), 'the office can manage every row it sees');
});

test('the parent-scope marker follows the organization tree, not the ActivityManage link, and is absent in the own scope', async () => {
	assert.equal((await call('MO', 'POST', '/manager/activities/ACT-1/transitions', { to: 'cancelled' })).status, 200);
	assert.equal((await call('MO', 'POST', '/manager/activities/ACT-2/announcements', { title: 'Hi', message: 'Hello' })).status, 201);
	const marked = (action: string, id: string) => (world.audit.find(a => a.action === action && (a.entityId === id || (a.after as any)?.activityId === id))?.after as any)?.actorScope;
	assert.equal(marked('activity.transition', 'ACT-1'), 'office');
	assert.equal(marked('announcement.publish', 'ACT-2'), 'office');

	world.links.add('MO|ACT-CLUBA');
	assert.equal((await edit('MO', 'ACT-CLUBA')).status, 200);
	const linked = world.audit.find(a => a.action === 'activity.update' && a.entityId === 'ACT-CLUBA')!;
	assert.equal((linked.after as any).actorScope, 'office', 'a link does not change where the office manager comes from');

	assert.equal((await edit('M1', 'ACT-2')).status, 200);
	const own = world.audit.find(a => a.action === 'activity.update' && a.entityId === 'ACT-2')!;
	assert.equal((own.after as any).actorScope, undefined, 'a linked faculty manager has no marker');
});

test('a refused request writes access_denied and no parent-scope marker', async () => {
	assert.equal((await edit('MC', 'ACT-CLUBB')).status, 404);
	assert.equal((await edit('MF', 'ACT-1')).status, 403);
	assert.ok(world.audit.some(a => a.action === 'access_denied' && a.actorUserId === 'MC' && a.entityId === 'ACT-CLUBB'));
	assert.ok(world.audit.some(a => a.action === 'access_denied' && a.actorUserId === 'MF' && a.entityId === 'ACT-1'));
	assert.ok(!world.audit.some(a => (a.after as any)?.actorScope));
});

test('creating needs an owning organization in scope: a club manager cannot create for the faculty, the faculty manager can for its club', async () => {
	assert.equal((await call('MC', 'POST', '/manager/activities', { title: 'No', organizationId: '1' })).status, 403);
	assert.equal((await call('MC', 'POST', '/manager/activities', { title: 'Yes', organizationId: '3' })).status, 201);
	assert.equal((await call('MF', 'POST', '/manager/activities', { title: 'Club of mine', organizationId: '3' })).status, 201);
	assert.equal((await call('MF', 'POST', '/manager/activities', { title: 'Other faculty', organizationId: '4' })).status, 403);
	assert.equal((await call('MO', 'POST', '/manager/activities', { title: 'Anywhere', organizationId: '5' })).status, 201);
	const created = [...world.activities.values()].filter(a => a.title === 'Club of mine');
	assert.equal(created.length, 1);
	assert.ok(world.links.has(`MF|${created[0]!.activityId}`), 'the creator is linked in ActivityManage');
});

test('department reports cover the organization and what is below it, within the manager scope', async () => {
	const report = async (who: string, org: string) => {
		const res = await call(who, 'GET', `/manager/reports/activities?scope=department&organizationId=${org}&from=2026-12-01&to=2026-12-31`);
		return { status: res.status, body: await res.json() as any };
	};
	const faculty = await report('MF', '1');
	assert.equal(faculty.status, 200);
	assert.ok(faculty.body.data.breakdown.some((b: any) => b.activityId === 'ACT-CLUBA'), 'the club below the faculty is counted');
	const club = await report('MC', '3');
	assert.deepEqual(club.body.data.breakdown.map((b: any) => b.activityId), ['ACT-CLUBA']);
	assert.equal((await report('MC', '1')).status, 403, 'a club manager cannot report on the faculty above');
	assert.equal((await report('MF', '4')).status, 403, 'nor a faculty manager on another faculty');
	assert.equal((await report('MO', '4')).status, 200);
	assert.ok(world.audit.some(a => a.action === 'access_denied' && a.actorUserId === 'MC' && a.entityId === '1'));
});

test('the scope is read on every request: an ended membership or a missing scope level grants nothing from the next call', async () => {
	assert.equal((await call('MF', 'GET', '/manager/activities/ACT-CLUBA')).status, 200);
	world.members.find(m => m.userId === 'MF')!.ended = true;
	assert.equal((await call('MF', 'GET', '/manager/activities/ACT-CLUBA')).status, 404);
	assert.equal((await call('MF', 'GET', '/manager/activities/ACT-1')).status, 404);

	assert.equal((await call('MC', 'GET', '/manager/activities/ACT-CLUBA')).status, 200);
	world.members.find(m => m.userId === 'MC')!.level = null;
	assert.equal((await call('MC', 'GET', '/manager/activities/ACT-CLUBA')).status, 404, 'a membership without a scope level grants no scope');
});
