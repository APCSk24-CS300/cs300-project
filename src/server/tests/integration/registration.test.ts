import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'registration-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore, FakeServiceLinkStore } = await import('../helpers/fakes.ts');
const { FakeRegistrationStore, fakeActivity } = await import('../helpers/registrationFakes.ts');

const identityStore = new FakeIdentityStore({
	student: { roles: ['student'], permissions: ['registration.create','activity.discovery.read'] },
	student2: { roles: ['student'], permissions: ['registration.create','activity.discovery.read'] },
	student3: { roles: ['student'], permissions: ['registration.create','activity.discovery.read'] },
	manager: { roles: ['manager'], permissions: ['registration.review','activity.discovery.read'] },
	other_manager: { roles: ['manager'], permissions: ['registration.review','activity.discovery.read'] },
	admin: { roles: ['administrator'], permissions: [] }
}, true);

// The app uses the real clock, so fixtures are relative to now.
const rel = (hours: number) => new Date(Date.now() + hours * 3_600_000);
// Capacity belongs to the session; the activity-level value is legacy and ignored (RegistrationService.freeSeats).
const session = (id: string, startHours: number, capacity: number | null = null) => ({ id, startsAt: rel(startHours), endsAt: rel(startHours + 2), location: 'Hall A', capacity });

let store: InstanceType<typeof FakeRegistrationStore>;
let server: Server, base: string;
const realError = console.error;

const token = (sub: string) => jwt.sign({ sub }, 'registration-test-secret');
const auth = (sub: string) => ({ Authorization: `Bearer ${token(sub)}` });
const json = (sub: string) => ({ ...auth(sub), 'Content-Type': 'application/json' });

async function call(method: string, path: string, init: { headers?: Record<string, string>, body?: unknown } = {}) {
	const res = await fetch(base + path, {
		method,
		headers: init.headers,
		body: init.body === undefined ? undefined : JSON.stringify(init.body)
	});
	const text = await res.text();
	const body = text ? JSON.parse(text) as any : null;
	return { status: res.status, body, data: body?.payload?.data, codes: (body?.payload?.data?.details ?? []).map((d: any) => d.code) };
}

before(async () => {
	console.error = () => {};
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		identityStore, settingsSource: new FakeSettingsSource(), requestLogStore: new FakeRequestLogStore(),
		serviceLinkStore: new FakeServiceLinkStore(),
		// delegate so each test can swap the store
		registrationStore: new Proxy({} as any, { get: (_t, name) => (store as any)[name].bind(store) }),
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
	store = new FakeRegistrationStore([
		fakeActivity({ id: 'ACT001', title: 'Beach Cleanup', capacity: 2, waitlistEnabled: true,
			registrationOpensAt: rel(-48), registrationClosesAt: rel(24 * 5), sessions: [session('11', 24 * 10, 2)] }),
		fakeActivity({ id: 'ACT002', title: 'Coding Workshop', registrationOpensAt: rel(-48), registrationClosesAt: rel(24 * 5),
			sessions: [session('21', 24 * 12), session('22', 24 * 13)], minSessionsRequired: 2 }),
		fakeActivity({ id: 'ACT003', title: 'Closed Talk', registrationOpensAt: rel(-96), registrationClosesAt: rel(-1),
			sessions: [session('31', 24 * 3)], managers: ['other_manager'] }),
		fakeActivity({ id: 'DRAFT1', status: 'draft', sessions: [session('41', 24 * 20)] })
	]);
});

// ---------- access ----------

test('every route needs a token and the right permission', async () => {
	assert.equal((await call('GET', '/activities/open')).status, 401);
	assert.equal((await call('GET', '/registrations/me', { headers: { Authorization: 'Bearer nope' } })).status, 401);
	assert.equal((await call('GET', '/activities/open', { headers: auth('manager') })).status, 403);
	assert.equal((await call('POST', '/activities/ACT001/registrations', { headers: json('admin'), body: {} })).status, 403);
	assert.equal((await call('GET', '/manager/registrations/activities', { headers: auth('student') })).status, 403);
	assert.equal(store.registrations.length, 0);
});

test('wrong methods are 405 and a JSON body needs application/json', async () => {
	assert.equal((await call('DELETE', '/activities/open', { headers: auth('student') })).status, 405);
	assert.equal((await call('GET', '/activities/ACT001/registrations', { headers: auth('student') })).status, 405);
	const r = await fetch(`${base}/activities/ACT001/registrations`, { method: 'POST', headers: { ...auth('student'), 'Content-Type': 'text/plain' }, body: '{}' });
	assert.equal(r.status, 415);
});

// ---------- UC-10 ----------

test('GET /activities/open lists open published activities with the caller entry', async () => {
	const r = await call('GET', '/activities/open', { headers: auth('student') });
	assert.equal(r.status, 200);
	assert.deepEqual(r.data.map((a: any) => a.id).sort(), ['ACT001', 'ACT002']);
	const a = r.data.find((x: any) => x.id === 'ACT001');
	assert.deepEqual([a.capacity, a.availableSeats, a.registrationState, a.waitlistEnabled, a.myRegistration], [2, 2, 'open', true, null]);
});

test('GET /activities/:id returns detail; hidden, unknown and malformed ids are 404', async () => {
	const r = await call('GET', '/activities/ACT002', { headers: auth('student') });
	assert.equal(r.status, 200);
	assert.deepEqual(r.data.sessions.map((s: any) => s.id), ['21', '22']);
	assert.equal(r.data.minSessionsRequired, 2);
	for (const id of ['DRAFT1', 'NOPE', 'bad%20id']) {
		assert.equal((await call('GET', `/activities/${id}`, { headers: auth('student') })).status, 404, id);
	}
});

test('public detail is anonymous, and only a previously published cancellation remains readable', async (t) => {
	const cancelledActivity=fakeActivity({id:'ACT004',status:'cancelled',wasPublished:true,registrationOpensAt:rel(-96),registrationClosesAt:rel(-1),sessions:[session('51',24*3)]});
	const cancelledDraft=fakeActivity({id:'CANCELDRAFT',status:'cancelled',sessions:[session('61',24*20)]});
	store.activities.push(cancelledActivity,cancelledDraft);
	t.after(()=>{store.activities=store.activities.filter(a=>a!==cancelledActivity&&a!==cancelledDraft);});
	const publicDetail = await call('GET', '/activities/ACT002');
	assert.equal(publicDetail.status, 200);
	assert.equal(publicDetail.data.myRegistration, null);
	assert.equal(publicDetail.data.eligible, null);
	assert.equal(publicDetail.data.activityStatus, 'published');
	const cancelled = await call('GET', '/activities/ACT004');
	assert.equal(cancelled.status, 200);
	assert.equal(cancelled.data.activityStatus, 'cancelled');
	assert.equal(cancelled.data.registrationState, 'closed');
	assert.equal((await call('POST', '/activities/ACT004/registrations', { headers: json('student'), body: {} })).status, 404);
	assert.equal((await call('GET', '/activities/CANCELDRAFT')).status, 404);
});

test('POST registers (201 + Location), then rejects the duplicate (409 ALREADY_REGISTERED)', async () => {
	const r = await call('POST', '/activities/ACT001/registrations', { headers: json('student'), body: {} });
	assert.equal(r.status, 201);
	assert.equal(r.data.registration.status, 'confirmed');
	assert.deepEqual(r.data.warnings, []);
	const again = await call('POST', '/activities/ACT001/registrations', { headers: json('student'), body: {} });
	assert.equal(again.status, 409);
	assert.deepEqual(again.codes, ['ALREADY_REGISTERED']);
});

test('POST maps each rule to its code', async () => {
	const closed = await call('POST', '/activities/ACT003/registrations', { headers: json('student'), body: {} });
	assert.deepEqual([closed.status, closed.codes], [409, ['REGISTRATION_CLOSED']]);

	const required = await call('POST', '/activities/ACT002/registrations', { headers: json('student'), body: {} });
	assert.deepEqual([required.status, required.codes], [400, ['SESSION_REQUIRED']]);

	const invalid = await call('POST', '/activities/ACT002/registrations', { headers: json('student'), body: { sessionIds: ['11'] } });
	assert.deepEqual([invalid.status, invalid.codes], [400, ['INVALID_SESSION']]);

	const badType = await call('POST', '/activities/ACT002/registrations', { headers: json('student'), body: { sessionIds: 'all' } });
	assert.deepEqual([badType.status, badType.codes], [400, ['INVALID_TYPE']]);

	const warned = await call('POST', '/activities/ACT002/registrations', { headers: json('student'), body: { sessionIds: ['21'] } });
	assert.equal(warned.status, 201);
	assert.deepEqual(warned.data.warnings.map((w: any) => w.code), ['BELOW_MIN_SESSIONS']);

	assert.equal((await call('POST', '/activities/DRAFT1/registrations', { headers: json('student'), body: {} })).status, 404);
});

test('full activity offers the waiting list, then FIFO entries; leaving answers 204', async () => {
	await call('POST', '/activities/ACT001/registrations', { headers: json('student'), body: {} });
	await call('POST', '/activities/ACT001/registrations', { headers: json('student2'), body: {} });

	const offer = await call('POST', '/activities/ACT001/registrations', { headers: json('student3'), body: {} });
	assert.deepEqual([offer.status, offer.codes], [409, ['WAITLIST_AVAILABLE']]);
	const detail = await call('GET', '/activities/ACT001', { headers: auth('student3') });
	assert.deepEqual([detail.data.registrationState, detail.data.waitlistAvailable], ['full', true]);

	const joined = await call('POST', '/activities/ACT001/registrations', { headers: json('student3'), body: { joinWaitlist: true } });
	assert.equal(joined.status, 201);
	assert.deepEqual([joined.data.registration.status, joined.data.registration.queuePosition], ['waitlisted', 1]);

	const id = joined.data.registration.id;
	assert.equal((await call('DELETE', `/registrations/${id}`, { headers: auth('student') })).status, 403);
	const left = await call('DELETE', `/registrations/${id}`, { headers: auth('student3') });
	assert.equal(left.status, 204);
	assert.equal(left.body, null);
	assert.equal((await call('GET', `/registrations/${id}`, { headers: auth('student3') })).status, 404);
});

test('schedule conflict is 409 with one detail per overlap, then 201 when acknowledged', async () => {
	store.activities.push(fakeActivity({ id: 'ACT009', title: 'Overlapping Seminar', registrationOpensAt: rel(-48),
		registrationClosesAt: rel(24 * 5), sessions: [{ ...session('91', 24 * 10 + 1) }] }));
	await call('POST', '/activities/ACT001/registrations', { headers: json('student'), body: {} });

	const warn = await call('POST', '/activities/ACT009/registrations', { headers: json('student'), body: {} });
	assert.deepEqual([warn.status, warn.codes], [409, ['SCHEDULE_CONFLICT']]);
	assert.match(warn.body.payload.data.details[0].message, /Beach Cleanup/);

	const ok = await call('POST', '/activities/ACT009/registrations', { headers: json('student'), body: { acknowledgeConflicts: true } });
	assert.equal(ok.status, 201);
});

// ---------- UC-11 / UC-12 ----------

test('my registrations: list, detail, ownership, cancel and promotion', async () => {
	const mine = (await call('POST', '/activities/ACT001/registrations', { headers: json('student'), body: {} })).data.registration;
	await call('POST', '/activities/ACT001/registrations', { headers: json('student2'), body: {} });
	const waiting = (await call('POST', '/activities/ACT001/registrations', { headers: json('student3'), body: { joinWaitlist: true } })).data.registration;

	const list = await call('GET', '/registrations/me', { headers: auth('student') });
	assert.deepEqual(list.data.map((r: any) => [r.activityId, r.status, r.canCancel]), [['ACT001', 'confirmed', true]]);
	assert.equal((await call('GET', `/registrations/${mine.id}`, { headers: auth('student2') })).status, 403);
	assert.equal((await call('GET', '/registrations/abc', { headers: auth('student') })).status, 404);

	assert.equal((await call('POST', `/registrations/${mine.id}/cancel`, { headers: auth('student2') })).status, 403);
	const cancelled = await call('POST', `/registrations/${mine.id}/cancel`, { headers: auth('student') });
	assert.equal(cancelled.status, 200);
	assert.equal(cancelled.data.status, 'cancelled');

	const promoted = await call('GET', `/registrations/${waiting.id}`, { headers: auth('student3') });
	assert.equal(promoted.data.status, 'confirmed');

	const twice = await call('POST', `/registrations/${mine.id}/cancel`, { headers: auth('student') });
	assert.deepEqual([twice.status, twice.codes], [409, ['INVALID_STATE']]);
});

test('cancellation after the deadline is 409 CANCELLATION_CLOSED', async () => {
	store.activities.push(fakeActivity({ id: 'SOON', registrationOpensAt: rel(-48), registrationClosesAt: rel(12), sessions: [session('51', 24)] }));
	const r = (await call('POST', '/activities/SOON/registrations', { headers: json('student'), body: {} })).data.registration;
	assert.equal(r.canCancel, false);
	const out = await call('POST', `/registrations/${r.id}/cancel`, { headers: auth('student') });
	assert.deepEqual([out.status, out.codes], [409, ['CANCELLATION_CLOSED']]);
});

// ---------- UC-14 ----------

test('manager lists assigned activities and filtered registrations; other activities are 403', async () => {
	await call('POST', '/activities/ACT001/registrations', { headers: json('student'), body: {} });
	await call('POST', '/activities/ACT001/registrations', { headers: json('student3'), body: {} });

	const activities = await call('GET', '/manager/registrations/activities', { headers: auth('manager') });
	assert.deepEqual(activities.data.map((a: any) => a.id).sort(), ['ACT001', 'ACT002']);
	assert.equal((await call('GET', '/manager/activities/ACT003/registrations', { headers: auth('manager') })).status, 403);
	assert.equal((await call('GET', '/manager/activities/NOPE/registrations', { headers: auth('manager') })).status, 404);

	const list = await call('GET', '/manager/activities/ACT001/registrations?facultyId=MATH', { headers: auth('manager') });
	assert.equal(list.status, 200);
	assert.deepEqual(list.data.items.map((i: any) => i.student.id), ['student3']);
	assert.equal(list.data.activity.confirmedCount, 2);

	const bad = await call('GET', '/manager/activities/ACT001/registrations?status=pending', { headers: auth('manager') });
	assert.deepEqual([bad.status, bad.codes], [400, ['INVALID_TYPE']]);
});

test('manager cancel requires a reason, is audited and checks assignment', async () => {
	const r = (await call('POST', '/activities/ACT001/registrations', { headers: json('student'), body: {} })).data.registration;

	const noReason = await call('POST', `/manager/registrations/${r.id}/cancel`, { headers: json('manager'), body: {} });
	assert.deepEqual([noReason.status, noReason.codes], [400, ['REQUIRED']]);
	assert.equal((await call('POST', `/manager/registrations/${r.id}/cancel`, { headers: json('other_manager'), body: { reason: 'x' } })).status, 403);

	const ok = await call('POST', `/manager/registrations/${r.id}/cancel`, { headers: json('manager'), body: { reason: 'Requested by email' } });
	assert.equal(ok.status, 200);
	assert.deepEqual(ok.data, { registrationId: r.id, outcome: 'cancelled', promotedCount: 0 });
	assert.equal(store.audit.length, 1);
	assert.equal(store.notifications[0]!.type, 'registration.cancelled_by_manager');
});

test('store failure is 503 and nothing is stored', async () => {
	store.fail = true;
	const r = await call('POST', '/activities/ACT001/registrations', { headers: json('student'), body: {} });
	assert.equal(r.status, 503);
	assert.equal(r.body.success, false);
	store.fail = false;
	assert.equal(store.registrations.length, 0);
});
