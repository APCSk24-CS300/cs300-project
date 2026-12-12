import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Scope on screen (spec 007 D-053, D-081): GET /manager/organizations returns the scope with the level, the parent and how each organization
// got into scope, plus the summary line shown on the activity list. The organization tree of the world: office 10 > faculty IT 1 > IT Club 3,
// office 10 > Student Volunteer Network 2, office 10 > faculty B 4 > Club B 5.
process.env.JWT_SECRET = 'manager-lookups-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');
const { scopeSummary } = await import('../../src/services/ManagerLookupService.ts');

let world: InstanceType<typeof ManagerWorld>;
let server: Server, base: string;
const realError = console.error;

async function organizations(sub: string) {
	const res = await fetch(`${base}/manager/organizations`, { headers: { Authorization: `Bearer ${jwt.sign({ sub }, 'manager-lookups-test-secret')}` } });
	const body = await res.json() as any;
	assertMatchesContract('GET', '/manager/organizations', res.status, body);
	return { status: res.status, data: body.data };
}

before(() => { console.error = () => {}; });
beforeEach(() => {
	world = ManagerWorld.default();
	server?.close();
	server = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, quiet: true } as any).listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

test('club manager: the club only, level club, parent faculty, "(1 club)"', async () => {
	const { status, data } = await organizations('MC');
	assert.equal(status, 200);
	assert.deepEqual(data.items, [{ organizationId: '3', name: 'IT Club', type: 'club', scopeLevel: 'club', parentOrganizationId: '1', via: 'membership' }]);
	assert.equal(data.summary.label, 'Managing: IT Club (1 club)');
	assert.deepEqual(data.summary.childCounts, { club: 1, faculty: 0, department: 0, student_affairs_office: 0 });
});

test('faculty manager: the faculty by membership and its club by descent, "includes 1 club"', async () => {
	const { data } = await organizations('MF');
	assert.deepEqual(data.items.map((o: any) => [o.organizationId, o.scopeLevel, o.via, o.parentOrganizationId]), [['1', 'faculty', 'membership', '10'], ['3', null, 'descendant', '1']]);
	assert.equal(data.summary.label, 'Managing: Faculty of Information Technology (includes 1 club)');
	assert.deepEqual(data.summary.childCounts, { club: 1, faculty: 1, department: 0, student_affairs_office: 0 });
});

test('office manager: every organization, "all organizations"', async () => {
	const { data } = await organizations('MO');
	assert.equal(data.items.length, 6);
	assert.deepEqual(data.items.find((o: any) => o.organizationId === '10'), { organizationId: '10', name: 'Student Affairs Office', type: 'student_affairs_office', scopeLevel: 'office', parentOrganizationId: null, via: 'membership' });
	assert.ok(data.items.filter((o: any) => o.organizationId !== '10').every((o: any) => o.via === 'descendant' && o.scopeLevel === null));
	assert.equal(data.summary.label, 'Managing: all organizations');
	assert.deepEqual(data.summary.childCounts, { club: 3, faculty: 2, department: 0, student_affairs_office: 1 });
});

test('several memberships are joined with "; "; none gives an empty list and a plain line', async () => {
	world.members.push({ userId: 'MC', orgId: '2', level: 'club' });
	const two = await organizations('MC');
	assert.equal(two.data.summary.label, 'Managing: IT Club (1 club); Student Volunteer Network (1 club)');
	const none = await organizations('M3');
	assert.deepEqual(none.data.items, []);
	assert.equal(none.data.summary.label, 'Managing: no organizations');
});

test('the scope line follows the membership on the next request (ended membership, no scope level)', async () => {
	world.members.find(m => m.userId === 'MF')!.ended = true;
	assert.deepEqual((await organizations('MF')).data.items, []);
	world.members.find(m => m.userId === 'MC')!.level = null;
	assert.deepEqual((await organizations('MC')).data.items, []);
});

test('scopeSummary counts clubs through nested organizations and singular or plural', () => {
	const o = (id: string, type: any, parent: string | null, via: any, level: any) => ({ organizationId: id, name: `Org ${id}`, type, scopeLevel: level, parentOrganizationId: parent, via });
	const none = scopeSummary([o('1', 'faculty', null, 'membership', 'faculty')]);
	assert.equal(none.label, 'Managing: Org 1 (includes 0 clubs)');
	const deep = scopeSummary([o('1', 'faculty', null, 'membership', 'faculty'), o('2', 'department', '1', 'descendant', null), o('3', 'club', '2', 'descendant', null), o('4', 'club', '1', 'descendant', null)]);
	assert.equal(deep.label, 'Managing: Org 1 (includes 2 clubs)');
	assert.equal(scopeSummary([o('1', 'faculty', null, 'membership', 'faculty'), o('4', 'club', '1', 'descendant', null)]).label, 'Managing: Org 1 (includes 1 club)');
});
