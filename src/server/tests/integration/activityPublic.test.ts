import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'activity-public-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof ManagerWorld>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'activity-public-test-secret')}` });

async function get(id: string, sub: string | null) {
	const res = await fetch(`${base}/activities/${id}`, { headers: sub ? auth(sub) : {} });
	const body = await res.json() as any;
	if (res.status !== 405) assertMatchesContract('GET', `/activities/${id}`, res.status, body);
	return { status: res.status, body };
}

before(() => { console.error = () => {}; });
beforeEach(() => {
	world = ManagerWorld.default();
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, activityDiscoveryStore: { list: async () => [] } as any, quiet: true });
	server?.close();
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

test('a published activity is visible to an eligible student, with its sessions and no manager fields', async () => {
	const out = await get('ACT-1', 'S1');
	assert.equal(out.status, 200);
	assert.equal(out.body.data.title, 'Open Day');
	assert.equal(out.body.data.sessions.length, 1);
	assert.equal(out.body.data.organizationName, 'Faculty of Information Technology');
	assert.ok(!('canManage' in out.body.data) && !('version' in out.body.data) && !('confirmedCount' in out.body.data));
});

test('drafts, a never-published cancelled activity and unknown ids are all 404, so existence is not revealed', async () => {
	for (const id of ['ACT-DRAFT', 'ACT-CANCELLED-DRAFT', 'ACT-NOPE']) assert.equal((await get(id, 'S1')).status, 404, id);
});

test('ongoing and completed activities stay readable', async () => {
	assert.equal((await get('ACT-ONGOING', 'S1')).status, 200);
	assert.equal((await get('ACT-DONE', 'S1')).status, 200);
});

test('eligibility: faculty and enrollment year both decide, no rows means everyone', async () => {
	assert.equal((await get('ACT-RESTRICTED', 'S1')).status, 200, 'IT, 2024');
	assert.equal((await get('ACT-RESTRICTED', 'S2')).status, 404, 'MCS, 2022');
	assert.equal((await get('ACT-RESTRICTED', 'M1')).status, 404, 'no student record, restricted activity');
	assert.equal((await get('ACT-1', 'M1')).status, 200, 'unrestricted activity');
});

test('announcements are embedded newest first', async () => {
	await world.createAnnouncement({ activityId: 'ACT-1', actorUserId: 'M1', title: 'First', message: 'one' });
	await world.createAnnouncement({ activityId: 'ACT-1', actorUserId: 'M1', title: 'Second', message: 'two' });
	const out = await get('ACT-1', 'S1');
	assert.deepEqual(out.body.data.announcements.map((a: any) => a.title), ['Second', 'First']);
});

test('401 without a token, and a draft published later becomes visible', async () => {
	assert.equal((await get('ACT-1', null)).status, 401);
	assert.equal((await get('ACT-DRAFT', 'S1')).status, 404);
	// a real publish needs the required fields (the database check enforces it); fill them as the manager would
	Object.assign(world.activities.get('ACT-DRAFT')!, { categoryId: '1', semesterId: '20261', scoringSemesterId: '20261', registrationOpensAt: '2026-12-01T01:00:00.000Z', registrationClosesAt: '2026-12-10T01:00:00.000Z' });
	await world.transition('ACT-DRAFT', 'published', null, 'M1');
	assert.equal((await get('ACT-DRAFT', 'S1')).status, 200);
});

async function landing(headers: Record<string, string>) {
	const asked: string[] = [];
	const visible = world.visible.bind(world);
	world.visible = (id: string, userId: string) => { asked.push(id); return visible(id, userId); };
	const res = await fetch(`${base}/activities/landing`, { headers });
	await res.text();
	return { status: res.status, asked };
}

test('the word landing is never read as an activity id', async () => {
	assert.deepEqual((await landing(auth('S1'))).asked, [], 'the activity read is never asked for an activity called landing');
});

test('a visitor without a token is not given a 401 for the landing path (it stays another group\'s public route)', async () => {
	const out = await landing({});
	assert.notEqual(out.status, 401);
	assert.deepEqual(out.asked, []);
});
