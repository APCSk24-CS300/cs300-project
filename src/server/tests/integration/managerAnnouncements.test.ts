import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'manager-announcements-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof ManagerWorld>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'manager-announcements-test-secret')}` });
const UNDOCUMENTED = [405, 503];

async function call(method: string, path: string, sub: string | null, body?: unknown) {
	const res = await fetch(base + path, {
		method, headers: { ...(sub ? auth(sub) : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body)
	});
	const json = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract(method, path, res.status, json);
	return { status: res.status, body: json };
}
const publish = (id: string, sub: string, body: unknown) => call('POST', `/manager/activities/${id}/announcements`, sub, body);

before(() => { console.error = () => {}; });
beforeEach(() => {
	world = ManagerWorld.default();
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, quiet: true });
	server?.close();
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

test('publish: the announcement is stored, listed newest first, shown to students, audited, and one notification per distinct person is created', async () => {
	const started = Date.now();
	const out = await publish('ACT-1', 'M1', { title: '  Room changed ', message: 'We moved to Hall B.' });
	assert.equal(out.status, 201);
	assert.equal(out.body.data.announcement.title, 'Room changed');
	assert.deepEqual(out.body.data.notifications, { status: 'queued', recipientCount: 4 });
	await publish('ACT-1', 'M1', { title: 'Second', message: 'later' });
	const list = await call('GET', '/manager/activities/ACT-1/announcements', 'M2');
	assert.deepEqual(list.body.data.items.map((a: any) => a.title), ['Second', 'Room changed']);
	assert.equal(list.body.data.pagination.totalItems, 2);
	const student = await call('GET', '/activities/ACT-1', 'S1');
	assert.deepEqual(student.body.data.announcements.map((a: any) => a.title), ['Second', 'Room changed']);
	assert.ok(Date.now() - started < 5000, 'visible within 5 seconds (SC-006)');
	// confirmed S1 S2 S3, waitlisted S4, follower S1: four people, once each, per announcement
	const first = world.notifications.filter(n => n.announcementId === '1');
	assert.deepEqual(first.map(n => n.userId).sort(), ['S1', 'S2', 'S3', 'S4']);
	assert.ok(first.every(n => n.type === 'activity_announcement' && n.message.includes('Open Day') && n.message.includes('Room changed')));
	assert.equal(world.notifications.some(n => n.userId === 'S5' || n.userId === 'S6'), false, 'cancelled and rejected registrants are not told');
	const audit = world.audit.filter(a => a.action === 'announcement.publish');
	assert.equal(audit.length, 2);
	assert.equal(audit[0]!.actorUserId, 'M1');
});

test('blank or invalid text is refused with every error and nothing is published or sent', async () => {
	const blank = await publish('ACT-1', 'M1', { title: '   ', message: '' });
	assert.equal(blank.status, 400);
	assert.deepEqual(blank.body.errors.map((e: any) => `${e.field}:${e.code}`).sort(), ['message:REQUIRED', 'title:REQUIRED']);
	const long = await publish('ACT-1', 'M1', { title: 'x'.repeat(201), message: 'ok' });
	assert.equal(long.body.errors[0].code, 'TOO_LONG');
	const extra = await publish('ACT-1', 'M1', { title: 'a', message: 'b', pinned: true });
	assert.equal(extra.body.errors[0].field, 'pinned');
	assert.equal(world.announcements.length, 0);
	assert.equal(world.notifications.length, 0);
});

test('only published or ongoing activities accept announcements (UC-19 A4)', async () => {
	for (const id of ['ACT-DRAFT', 'ACT-DONE', 'ACT-CANCELLED-DRAFT']) {
		world.links.add(`M1|${id}`);
		const out = await publish(id, 'M1', { title: 'a', message: 'b' });
		assert.equal(out.status, 409, id);
		assert.equal(out.body.code, 'ACTIVITY_UNAVAILABLE');
	}
	world.links.add('M1|ACT-ONGOING');
	assert.equal((await publish('ACT-ONGOING', 'M1', { title: 'a', message: 'b' })).status, 201);
	assert.equal(world.announcements.filter(a => a.activityId !== 'ACT-ONGOING').length, 0);
});

test('scope: M2 (same department, not linked) gets 403, M3 and M4 get 404, each audited; nothing is published', async () => {
	assert.equal((await publish('ACT-1', 'M2', { title: 'a', message: 'b' })).status, 403);
	assert.equal((await publish('ACT-1', 'M3', { title: 'a', message: 'b' })).status, 404);
	assert.equal((await publish('ACT-1', 'M4', { title: 'a', message: 'b' })).status, 404);
	assert.equal((await call('GET', '/manager/activities/ACT-1/announcements', 'M3')).status, 404);
	assert.equal(world.announcements.length, 0);
	assert.deepEqual(world.audit.filter(a => a.action === 'access_denied').map(a => a.actorUserId), ['M2', 'M3', 'M4', 'M3']);
	assert.equal((await publish('ACT-1', 'S1', { title: 'a', message: 'b' })).status, 403);
	assert.equal((await publish('ACT-1', 'ADMIN', { title: 'a', message: 'b' })).status, 403);
	assert.equal((await publish('ACT-1', null as any, { title: 'a', message: 'b' })).status, 401);
	assert.equal((await publish('NOPE', 'M1', { title: 'a', message: 'b' })).status, 404);
});

test('a notification failure keeps the announcement published, reports it, and the retry creates each notice exactly once (UC-19 A6)', async () => {
	world.failNotices = true;
	const out = await publish('ACT-1', 'M1', { title: 'Important', message: 'Please read' });
	assert.equal(out.status, 201);
	assert.equal(out.body.data.notifications.status, 'failed');
	assert.equal(world.announcements.length, 1, 'still published');
	assert.equal(world.notifications.length, 0);
	assert.equal((await call('GET', '/activities/ACT-1', 'S1')).body.data.announcements.length, 1, 'students see it');
	world.failNotices = false;
	const id = out.body.data.announcement.announcementId;
	const retry = await call('POST', `/manager/activities/ACT-1/announcements/${id}/notifications/retry`, 'M1');
	assert.deepEqual(retry.body.data, { status: 'queued', recipientCount: 4 });
	assert.equal(world.notifications.length, 4);
	await call('POST', `/manager/activities/ACT-1/announcements/${id}/notifications/retry`, 'M1');
	assert.equal(world.notifications.length, 4, 'a second retry never notifies twice');
});

test('retry: an unknown announcement is 404, and M2 is refused', async () => {
	assert.equal((await call('POST', '/manager/activities/ACT-1/announcements/99/notifications/retry', 'M1')).status, 404);
	const made = await publish('ACT-1', 'M1', { title: 'a', message: 'b' });
	assert.equal((await call('POST', `/manager/activities/ACT-1/announcements/${made.body.data.announcement.announcementId}/notifications/retry`, 'M2')).status, 403);
});

test('the list is paged and validated; an announcement cannot be edited or deleted (405)', async () => {
	for (let i = 0; i < 3; i++) await publish('ACT-1', 'M1', { title: `n${i}`, message: 'm' });
	const page = await call('GET', '/manager/activities/ACT-1/announcements?limit=2&page=2', 'M1');
	assert.equal(page.body.data.items.length, 1);
	assert.equal(page.body.data.pagination.totalPages, 2);
	assert.equal((await call('GET', '/manager/activities/ACT-1/announcements?page=0', 'M1')).status, 400);
	for (const method of ['PATCH', 'PUT', 'DELETE']) {
		const res = await fetch(`${base}/manager/activities/ACT-1/announcements`, { method, headers: { ...auth('M1'), 'Content-Type': 'application/json' }, body: method === 'DELETE' ? undefined : '{}' });
		assert.equal(res.status, 405, method);
	}
});
