import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'manager-activities-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, publicationFixture } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof ManagerWorld>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'manager-activities-test-secret')}` });
const UNDOCUMENTED = [405, 503];

async function call(method: string, path: string, sub: string | null, body?: unknown, headers: Record<string, string> = {}) {
	const res = await fetch(base + path, {
		method, headers: { ...(sub ? auth(sub) : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const json = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract(method, path, res.status, json);
	return { status: res.status, body: json, etag: res.headers.get('etag') };
}
const write = (method: string, path: string, sub: string, body: unknown, etag: string | number) => call(method, path, sub, body, { 'If-Match': `"${String(etag).replace(/"/g, '')}"` });

before(() => {
	console.error = () => {};
});

// The world is replaced for every test; the app is rebuilt around it so each test starts from the same data.
beforeEach(() => {
	world = ManagerWorld.default();
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, quiet: true
	});
	server?.close();
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => {
	console.error = realError;
	server.close();
});

const SESSION = (day: number, hour = 9) => ({ startsAt: `2026-12-${day}T${String(hour).padStart(2, '0')}:00:00+07:00`, endsAt: `2026-12-${day}T${String(hour + 3).padStart(2, '0')}:00:00+07:00`, accessMode: 'offline', location: 'Hall B' });
const PUBLISHABLE = {
	description: 'Workshop for everyone', categoryId: '1', semesterId: '20261', scoringSemesterId: '20261', registrationOpensAt: '2026-12-01T08:00:00+07:00',
	registrationClosesAt: '2026-12-10T08:00:00+07:00', sessions: [SESSION(20)]
};

test('access: 401, 403 for a student and an administrator, 405, 415, and the permission is read on every request', async () => {
	assert.equal((await call('GET', '/manager/activities', null)).status, 401);
	assert.equal((await call('GET', '/manager/activities', 'S1')).body.code, 'FORBIDDEN');
	assert.equal((await call('GET', '/manager/activities', 'ADMIN')).status, 403);
	assert.equal((await call('POST', '/manager/activities', 'ADMIN', { title: 'x', organizationId: '1' })).status, 403);
	const res = await fetch(`${base}/manager/activities`, { method: 'DELETE', headers: auth('M1') });
	assert.equal(res.status, 405);
	const wrongType = await fetch(`${base}/manager/activities`, { method: 'POST', headers: { ...auth('M1'), 'Content-Type': 'text/plain' }, body: 'x' });
	assert.equal(wrongType.status, 415);
	assert.equal((await call('GET', '/manager/activities', 'M1')).status, 200);
});

test('list: only the manager\'s organizations, canManage per activity, filters and validation', async () => {
	const m1 = await call('GET', '/manager/activities?limit=100', 'M1');
	const ids = m1.body.data.items.map((a: any) => a.activityId);
	assert.ok(ids.includes('ACT-1') && ids.includes('ACT-DRAFT'));
	assert.ok(!ids.includes('ACT-OTHER'));
	const byId = Object.fromEntries(m1.body.data.items.map((a: any) => [a.activityId, a]));
	assert.equal(byId['ACT-1'].canManage, true);
	assert.equal(byId['ACT-DONE'].canManage, false);
	assert.equal(byId['ACT-1'].confirmedCount, 3);
	assert.deepEqual((await call('GET', '/manager/activities', 'M3')).body.data.items, []);
	assert.deepEqual((await call('GET', '/manager/activities', 'M4')).body.data.items.map((a: any) => a.activityId), ['ACT-OTHER']);
	assert.deepEqual((await call('GET', '/manager/activities?status=draft', 'M2')).body.data.items.map((a: any) => a.activityId), ['ACT-DRAFT']);
	assert.equal((await call('GET', '/manager/activities?status=bogus', 'M1')).status, 400);
	assert.equal((await call('GET', '/manager/activities?q=bootcamp', 'M1')).body.data.items.length, 1);
	assert.equal((await call('GET', '/manager/activities?page=0', 'M1')).status, 400);
});

test('list: "can manage" and "created by me" narrow the scope, combine with other filters and refuse other values (D-105)', async () => {
	const ids = async (query: string, who = 'M1') => (await call('GET', `/manager/activities?limit=100${query}`, who)).body.data.items.map((a: any) => a.activityId);
	const all = (await call('GET', '/manager/activities?limit=100', 'M1')).body.data.items;
	assert.deepEqual(await ids('&manageable=true'), all.filter((a: any) => a.canManage).map((a: any) => a.activityId));
	assert.ok(!(await ids('&manageable=true')).includes('ACT-DONE'));
	assert.deepEqual(await ids('&manageable=false&createdByMe=false'), all.map((a: any) => a.activityId));
	const made = (await call('POST', '/manager/activities', 'M1', { title: 'Made by me', organizationId: '1' })).body.data.activityId;
	assert.deepEqual(await ids('&createdByMe=true'), [made]);
	assert.deepEqual(await ids('&createdByMe=true&manageable=true&status=published'), []);
	assert.deepEqual(await ids('&createdByMe=true', 'M4'), []);
	for (const query of ['manageable=yes', 'createdByMe=1']) {
		const out = await call('GET', `/manager/activities?${query}`, 'M1');
		assert.equal(out.status, 400);
		assert.equal(out.body.errors[0].field, query.split('=')[0]);
	}
});

test('create: a draft needs a title and an organization, links the creator, is audited, and is not visible to students', async () => {
	const out = await call('POST', '/manager/activities', 'M1', { title: '  Seminar  ', organizationId: '1' });
	assert.equal(out.status, 201);
	assert.ok(out.etag);
	assert.equal(out.body.data.status, 'draft');
	assert.equal(out.body.data.title, 'Seminar');
	assert.equal(out.body.data.canManage, true);
	assert.equal(out.body.data.cancellationDeadline, null);
	const id = out.body.data.activityId;
	assert.ok(world.audit.some(a => a.action === 'activity.create' && a.entityId === id && a.actorUserId === 'M1'));
	assert.equal((await call('GET', `/activities/${id}`, 'S1')).status, 404);
});

test('create: errors keep the draft out, name every field, and a manager of another department is refused', async () => {
	const before = world.activities.size;
	const bad = await call('POST', '/manager/activities', 'M1', { title: ' ', organizationId: '1', capacity: 0, sessions: [{ startsAt: '2026-12-20T12:00:00+07:00', endsAt: '2026-12-20T09:00:00+07:00', accessMode: 'offline', location: 'x' }] });
	assert.equal(bad.status, 400);
	const fields = bad.body.errors.map((e: any) => `${e.field}:${e.code}`).sort();
	assert.deepEqual(fields, ['capacity:INVALID_VALUE', 'sessions[0].endsAt:INVALID_RANGE', 'title:REQUIRED']);
	assert.equal(world.activities.size, before);
	assert.equal((await call('POST', '/manager/activities', 'M1', { title: 'x' })).body.errors[0].field, 'organizationId');
	const denied = await call('POST', '/manager/activities', 'M3', { title: 'Sneaky', organizationId: '1' });
	assert.equal(denied.status, 403);
	assert.equal((await call('POST', '/manager/activities', 'M1', { title: 'Wrong org', organizationId: '2' })).status, 403);
	assert.equal(world.activities.size, before);
	assert.ok(world.audit.some(a => a.action === 'access_denied' && a.actorUserId === 'M3'));
});

test('create: unlimited capacity, the deadline is calculated by the server and cannot be sent', async () => {
	const ok = await call('POST', '/manager/activities', 'M1', { title: 'Unlimited', organizationId: '1', capacity: null, sessions: [SESSION(20)] });
	assert.equal(ok.status, 201);
	assert.equal(ok.body.data.capacity, null);
	assert.equal(Date.parse(ok.body.data.cancellationDeadline), Date.parse('2026-12-17T09:00:00+07:00'));
	const sent = await call('POST', '/manager/activities', 'M1', { title: 'Deadline', organizationId: '1', cancellationDeadline: '2026-12-01T00:00:00Z' });
	assert.equal(sent.status, 400);
	assert.equal(sent.body.errors[0].field, 'cancellationDeadline');
});

test('create: a single-semester activity scores in its semester; rules reject a waiting list on several sessions and a bad minimum', async () => {
	const ok = await call('POST', '/manager/activities', 'M1', { title: 'Scoring', organizationId: '1', semesterId: '20261' });
	assert.equal(ok.body.data.scoringSemesterId, '20261');
	const bad = await call('POST', '/manager/activities', 'M1', { title: 'Rules', organizationId: '1', waitlistEnabled: true, minAttendedSessions: 5, sessions: [SESSION(20), SESSION(21)] });
	assert.deepEqual(bad.body.errors.map((e: any) => e.field).sort(), ['minAttendedSessions', 'waitlistEnabled']);
	const unknown = await call('POST', '/manager/activities', 'M1', { title: 'Refs', organizationId: '1', categoryId: '99', eligibility: { enrollmentYears: [2024], facultyIds: ['NOPE'] } });
	assert.deepEqual(unknown.body.errors.map((e: any) => e.field).sort(), ['categoryId', 'eligibility.facultyIds[0]']);
});

test('read: a member may read any activity of the organization, another department gets 404, and both are audited when refused', async () => {
	assert.equal((await call('GET', '/manager/activities/ACT-1', 'M2')).body.data.canManage, false);
	assert.equal((await call('GET', '/manager/activities/ACT-1', 'M1')).body.data.canManage, true);
	assert.equal((await call('GET', '/manager/activities/ACT-1', 'M3')).status, 404);
	assert.equal((await call('GET', '/manager/activities/ACT-1', 'M4')).status, 404);
	assert.equal((await call('GET', '/manager/activities/NOPE', 'M1')).status, 404);
	assert.equal(world.audit.filter(a => a.action === 'access_denied' && a.entityId === 'ACT-1').length, 2);
});

test('edit: needs If-Match (428), a stale version returns the latest (412), and nothing is overwritten', async () => {
	const url = '/manager/activities/ACT-DRAFT';
	assert.equal((await call('PATCH', url, 'M1', { title: 'x' })).status, 428);
	const first = await write('PATCH', url, 'M1', { title: 'Renamed draft' }, 1);
	assert.equal(first.status, 200);
	assert.equal(first.etag, '"2"');
	assert.equal(first.body.data.version, 2);
	const stale = await write('PATCH', url, 'M2', { title: 'Overwrite' }, 1);
	assert.equal(stale.status, 403, 'M2 is not linked');
	const stale2 = await write('PATCH', url, 'M1', { title: 'Overwrite' }, 1);
	assert.equal(stale2.status, 412);
	assert.equal(stale2.body.code, 'PRECONDITION_FAILED');
	assert.equal(stale2.body.current.title, 'Renamed draft');
	assert.equal(world.activities.get('ACT-DRAFT')!.title, 'Renamed draft');
	assert.equal((await call('PATCH', url, 'M1', { title: 'x' }, { 'If-Match': 'nonsense' })).status, 400);
});

test('edit: scope, the organization cannot change, closed activities are refused, and each write is audited with before and after', async () => {
	assert.equal((await write('PATCH', '/manager/activities/ACT-1', 'M2', { title: 'x' }, 1)).status, 403);
	assert.equal((await write('PATCH', '/manager/activities/ACT-1', 'M3', { title: 'x' }, 1)).status, 404);
	assert.equal((await write('PATCH', '/manager/activities/ACT-1', 'M4', { title: 'x' }, 1)).status, 404);
	assert.equal((await write('PATCH', '/manager/activities/ACT-1', 'M1', { organizationId: '2' }, 1)).status, 400);
	const done = await write('PATCH', '/manager/activities/ACT-DONE', 'M1', { title: 'x' }, 1);
	assert.equal(done.status, 403, 'M1 is a member but not linked to ACT-DONE');
});

test('edit: a member who is not linked is refused with 403 and the attempt is audited', async () => {
	world.links.add('M1|ACT-DONE');
	const closed = await write('PATCH', '/manager/activities/ACT-DONE', 'M1', { title: 'x' }, 1);
	assert.equal(closed.status, 409);
	assert.equal(closed.body.code, 'ACTIVITY_CLOSED');
	const m2 = await write('PATCH', '/manager/activities/ACT-1', 'M2', { title: 'x' }, 1);
	assert.equal(m2.status, 403);
	assert.ok(world.audit.some(a => a.action === 'access_denied' && a.actorUserId === 'M2' && a.entityId === 'ACT-1'));
	assert.equal(world.activities.get('ACT-1')!.title, 'Open Day');
	const ok = await write('PATCH', '/manager/activities/ACT-1', 'M1', { title: 'Open Day 2026' }, 1);
	assert.equal(ok.status, 200);
	const entry = world.audit.find(a => a.action === 'activity.update' && a.entityId === 'ACT-1')!;
	assert.deepEqual(entry.before, { title: 'Open Day' });
	assert.deepEqual(entry.after, { title: 'Open Day 2026', actorOrganizationId: '1', actorOrganizationName: 'Faculty of Information Technology', owningOrganizationId: '1', owningOrganizationName: 'Faculty of Information Technology' });
	assert.ok(entry.at && entry.actorUserId === 'M1');
});

test('edit: a published activity must stay publishable', async () => {
	const out = await write('PATCH', '/manager/activities/ACT-1', 'M1', { description: null, sessions: [] }, 1);
	assert.equal(out.status, 400);
	assert.deepEqual(out.body.errors.map((e: any) => e.field).sort(), ['description', 'sessions']);
	assert.equal(world.activities.get('ACT-1')!.version, 1);
});

test('capacity below the confirmed count needs confirmation; the excess move to the front of the waiting list and are notified', async () => {
	const url = '/manager/activities/ACT-1';
	const ask = await write('PATCH', url, 'M1', { capacity: 1 }, 1);
	assert.equal(ask.status, 409);
	assert.equal(ask.body.code, 'CAPACITY_CONFIRMATION_REQUIRED');
	assert.equal(ask.body.confirmedCount, 3);
	assert.equal(ask.body.excessCount, 2);
	assert.equal(world.activities.get('ACT-1')!.capacity, 3, 'nothing changed');
	const waitingBefore = world.registrations.find(r => r.userId === 'S4')!.queue!;
	const done = await write('PATCH', url, 'M1', { capacity: 1, confirmCapacityReduction: true }, 1);
	assert.equal(done.status, 200);
	assert.equal(done.body.data.confirmedCount, 1);
	assert.equal(done.body.data.notifications.status, 'queued');
	const moved = world.registrations.filter(r => r.activityId === 'ACT-1' && (r.userId === 'S2' || r.userId === 'S3'));
	assert.ok(moved.every(r => r.status === 'waitlisted' && r.queue! < waitingBefore), 'in front of the queue');
	assert.ok(moved.find(r => r.userId === 'S2')!.queue! < moved.find(r => r.userId === 'S3')!.queue!, 'earliest registered first');
	const types = world.notifications.filter(n => n.type === 'activity_capacity_waitlisted').map(n => n.userId).sort();
	assert.deepEqual(types, ['S2', 'S3']);
	assert.ok(world.audit.some(a => a.action === 'activity.capacity_reduction_confirmed' && a.entityId === 'ACT-1'));
	assert.equal((await write('PATCH', url, 'M1', { capacity: 5 }, 2)).body.data.notifications ?? null, null, 'raising capacity sends no notice');
});

test('with the waiting list off the excess registrants are cancelled and notified (D-016)', async () => {
	const done = await write('PATCH', '/manager/activities/ACT-2', 'M1', { capacity: 1, confirmCapacityReduction: true }, 1);
	assert.equal(done.status, 200);
	assert.equal(world.registrations.filter(r => r.activityId === 'ACT-2' && r.status === 'cancelled').length, 1);
	assert.deepEqual(world.notifications.filter(n => n.type === 'activity_capacity_cancelled').map(n => n.userId), ['S2']);
});

test('a schedule change, even a start-only one, recalculates the deadline and notifies each person once', async () => {
	const out = await write('PATCH', '/manager/activities/ACT-1', 'M1', { sessions: [{ ...SESSION(22), sessionId: world.activities.get('ACT-1')!.sessions[0]!.sessionId }] }, 1);
	assert.equal(out.status, 200);
	assert.equal(Date.parse(out.body.data.cancellationDeadline), Date.parse('2026-12-19T09:00:00+07:00'));
	const notices = world.notifications.filter(n => n.type === 'activity_schedule_changed');
	assert.deepEqual(notices.map(n => n.userId).sort(), ['S1', 'S2', 'S3', 'S4'], 'confirmed, waitlisted and followers, S1 only once');
	assert.ok(notices.every(n => n.message.includes('Open Day')));
	const startOnly = await write('PATCH', '/manager/activities/ACT-1', 'M1', { sessions: [{ startsAt: '2026-12-22T08:00:00+07:00', endsAt: '2026-12-22T12:00:00+07:00', accessMode: 'offline', location: 'Hall B', sessionId: world.activities.get('ACT-1')!.sessions[0]!.sessionId }] }, 2);
	assert.equal(Date.parse(startOnly.body.data.cancellationDeadline), Date.parse('2026-12-19T08:00:00+07:00'));
});

test('editing a draft sends no notice', async () => {
	await write('PATCH', '/manager/activities/ACT-DRAFT', 'M1', { sessions: [SESSION(20)] }, 1);
	assert.equal(world.notifications.length, 0);
});

test('a notice failure never undoes the change and is reported', async () => {
	world.failNotices = true;
	const out = await write('PATCH', '/manager/activities/ACT-1', 'M1', { sessions: [{ ...SESSION(22), sessionId: world.activities.get('ACT-1')!.sessions[0]!.sessionId }] }, 1);
	assert.equal(out.status, 200);
	assert.equal(out.body.data.notifications.status, 'failed');
	assert.equal(world.activities.get('ACT-1')!.version, 2);
	assert.equal(world.notifications.length, 0);
});

test('publish: an incomplete draft is refused with the reasons and stays a draft; a complete one is published', async () => {
	const path = '/manager/activities/ACT-DRAFT/publish';
	assert.equal((await write('POST', path, 'M1', undefined, 1)).status, 415);
	for (const invalid of [{}, { ...publicationFixture, points: 10 }, { ...publicationFixture, packageDigest: 'bad' }, { ...publicationFixture, actor: 'M2' },
		{ ...publicationFixture, mode: 'required_numeric_base' }, { ...publicationFixture, ruleKey: 'extra' }]) {
		assert.equal((await write('POST', path, 'M1', invalid, 1)).status, 422);
	}
	const refused = await write('POST', '/manager/activities/ACT-DRAFT/publish', 'M1', publicationFixture, 1);
	assert.equal(refused.status, 422);
	assert.equal(refused.body.code, 'NOT_PUBLISHABLE');
	assert.deepEqual(refused.body.errors.map((e: any) => e.field).sort(), ['categoryId', 'description', 'registrationClosesAt', 'registrationOpensAt', 'scoringSemesterId', 'semesterId', 'sessions']);
	assert.equal(world.activities.get('ACT-DRAFT')!.status, 'draft');
	assert.equal(world.activities.get('ACT-DRAFT')!.version, 1);
	assert.equal((await call('POST', '/manager/activities/ACT-DRAFT/publish', 'M1', publicationFixture)).status, 428);
	assert.equal((await write('PATCH', '/manager/activities/ACT-DRAFT', 'M1', PUBLISHABLE, 1)).status, 200);
	assert.equal((await call('GET', '/activities/ACT-DRAFT', 'S1')).status, 404, 'still a draft');
	assert.equal((await write('POST', path, 'M1', publicationFixture, 1)).status, 412);
	const done = await write('POST', '/manager/activities/ACT-DRAFT/publish', 'M1', publicationFixture, 2);
	assert.equal(done.status, 200);
	assert.equal(done.body.data.status, 'published');
	assert.ok(world.audit.some(a => a.action === 'activity.publish' && a.entityId === 'ACT-DRAFT'));
	assert.equal((await call('GET', '/activities/ACT-DRAFT', 'S1')).status, 200, 'published and visible');
	const replay = await write('POST', path, 'M1', publicationFixture, 2);
	assert.equal(replay.etag, done.etag);
	assert.equal(replay.status, 200);
	assert.equal(world.audit.filter(a => a.action === 'activity.publish' && a.entityId === 'ACT-DRAFT').length, 1);
	const again = await write('POST', '/manager/activities/ACT-DRAFT/publish', 'M1', publicationFixture, 3);
	assert.equal(again.status, 409);
	assert.equal(again.body.code, 'INVALID_TRANSITION');
});

test('publish needs the ActivityManage link: M2 gets 403, M3 gets 404', async () => {
	assert.equal((await write('POST', '/manager/activities/ACT-DRAFT/publish', 'M2', publicationFixture, 1)).status, 403);
	assert.equal((await write('POST', '/manager/activities/ACT-DRAFT/publish', 'M3', publicationFixture, 1)).status, 404);
	assert.equal(world.activities.get('ACT-DRAFT')!.status, 'draft');
});

test('transitions follow BR-ACT-06; cancelling a published activity notifies; closed states are final', async () => {
	const t = (id: string, to: unknown, v: number, who = 'M1') => write('POST', `/manager/activities/${id}/transitions`, who, { to }, v);
	const draftToOngoing = await t('ACT-DRAFT', 'ongoing', 1);
	assert.equal(draftToOngoing.status, 409);
	assert.equal(draftToOngoing.body.code, 'INVALID_TRANSITION');
	assert.deepEqual(draftToOngoing.body.allowed, ['published', 'cancelled']);
	assert.equal((await t('ACT-1', 'draft', 1)).status, 400);
	assert.equal((await t('ACT-1', 'completed', 1)).status, 409, 'published cannot jump to completed');
	const ongoing = await t('ACT-1', 'ongoing', 1);
	assert.equal(ongoing.body.data.status, 'ongoing');
	assert.equal(world.notifications.length, 0, 'ongoing sends no notice');
	assert.equal((await t('ACT-1', 'completed', 2)).body.data.status, 'completed');
	const closed = await t('ACT-1', 'cancelled', 3);
	assert.equal(closed.status, 409);
	assert.equal(closed.body.code, 'ACTIVITY_CLOSED');
	const cancelled = await t('ACT-2', 'cancelled', 1);
	assert.equal(cancelled.body.data.status, 'cancelled');
	assert.deepEqual(world.notifications.filter(n => n.type === 'activity_cancelled').map(n => n.userId).sort(), ['S1', 'S2']);
	assert.equal((await t('ACT-2', 'ongoing', 2, 'M2')).status, 403);
	const cancelDraft = await t('ACT-DRAFT', 'cancelled', 1);
	assert.equal(cancelDraft.body.data.status, 'cancelled');
	assert.equal(world.notifications.filter(n => n.activityId === 'ACT-DRAFT').length, 0, 'a draft has nobody to tell');
});

test('lookups: organizations are the caller\'s scope (D-055), faculties need activity.manage', async () => {
	const own = await call('GET', '/manager/organizations', 'M1');
	assert.deepEqual(own.body.data.items.map((o: any) => o.organizationId), ['1', '3'], 'the faculty and the club below it, by name');
	assert.deepEqual((await call('GET', '/manager/organizations', 'MC')).body.data.items.map((o: any) => o.organizationId), ['3'], 'a club manager sees only the club');
	assert.equal((await call('GET', '/manager/organizations', 'MO')).body.data.items.length, 6, 'the office sees every organization');
	assert.deepEqual((await call('GET', '/manager/organizations', 'M3')).body.data.items, []);
	assert.equal((await call('GET', '/manager/organizations', 'S1')).status, 403);
	assert.equal((await call('GET', '/manager/faculties', 'M1')).body.data.items.length, 2);
	assert.equal((await call('GET', '/manager/faculties', 'ADMIN')).status, 403);
	assert.equal((await call('GET', '/manager/faculties', null)).status, 401);
	assert.deepEqual((await call('GET', '/manager/categories', 'M1')).body.data.items.map((c: any) => c.categoryId), ['1', '2']);
	assert.equal((await call('GET', '/manager/semesters', 'M1')).body.data.items[0].semesterId, '20263');
	assert.equal((await call('GET', '/manager/semesters', 'S1')).status, 403);
	assert.equal((await call('GET', '/manager/categories', 'ADMIN')).status, 403);
});

test('a database failure answers 503 and the permission is checked first', async () => {
	world.failStore = true;
	const res = await call('GET', '/manager/activities', 'M1');
	assert.equal(res.status, 503);
	assert.equal(res.body.code, 'SERVICE_UNAVAILABLE');
});
