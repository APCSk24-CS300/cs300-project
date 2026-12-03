import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CalendarSourceEntry } from '../../src/types/Calendar.ts';

process.env.JWT_SECRET = 'calendar-export-contract-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore, FakeServiceLinkStore } = await import('../helpers/fakes.ts');
const { FakeRegistrationStore } = await import('../helpers/registrationFakes.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

const identityStore = new FakeIdentityStore({
	student: { roles: ['student'], permissions: [] },
	'student-2': { roles: ['student'], permissions: [] },
	manager: { roles: ['manager'], permissions: [] }
}, true);

const confirmedEntry: CalendarSourceEntry = {
	id: 'registration-1-session-1',
	activityId: 'activity-1',
	activityTitle: 'Campus Volunteer Day',
	status: 'Confirmed',
	entryType: 'SelectedSession',
	startsAt: '2026-12-10T03:00:00.000Z',
	endsAt: '2026-12-10T04:30:00.000Z',
	location: 'Science Building',
	accessMode: 'hybrid',
	accessLink: 'https://meet.example.edu/campus-volunteer'
};

const anotherStudentsEntry: CalendarSourceEntry = {
	...confirmedEntry,
	id: 'registration-2-session-1',
	activityId: 'private-activity',
	activityTitle: 'Another Student Private Schedule'
};

const entriesByStudent: Record<string, CalendarSourceEntry[]> = {
	student: [confirmedEntry],
	'student-2': [anotherStudentsEntry]
};
const exportReads: string[] = [];
let storeUnavailable = false;
const calendarStore = {
	async listForStudent() { return []; },
	async listConfirmedForExport(userId: string) {
		exportReads.push(userId);
		if (storeUnavailable) throw new Error('calendar export source unavailable');
		return entriesByStudent[userId] ?? [];
	}
};

let server: Server;
let base: string;
const secret = 'calendar-export-contract-test-secret';
const token = (sub: string) => jwt.sign({ sub }, secret);

async function call(sub?: string, ownerOverride?: string) {
	const url = new URL(`${base}/calendar/export`);
	if (ownerOverride) url.searchParams.set('studentId', ownerOverride);
	const response = await fetch(url, {
		headers: sub ? { Authorization: `Bearer ${token(sub)}` } : {}
	});
	return { response, body: response.headers.get('content-type')?.includes('application/json')
		? await response.json() as Record<string, unknown>
		: null };
}

before(() => {
	server = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		identityStore,
		settingsSource: new FakeSettingsSource(),
		requestLogStore: new FakeRequestLogStore(),
		serviceLinkStore: new FakeServiceLinkStore(),
		registrationStore: new FakeRegistrationStore(),
		calendarStore,
		quiet: true
	} as any).listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
	await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

beforeEach(() => {
	storeUnavailable = false;
	exportReads.length = 0;
});

test('GET /calendar/export returns an attached, non-cacheable iCalendar file', async () => {
	const { response } = await call('student');

	assert.equal(response.status, 200);
	assert.equal(response.headers.get('content-type'), 'text/calendar; charset=utf-8');
	assert.equal(response.headers.get('content-disposition'), 'attachment; filename="myHCMUS-calendar.ics"');
	assert.equal(response.headers.get('cache-control'), 'no-store');
	assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
	const text = await response.text();
	assert.match(text, /^BEGIN:VCALENDAR\r\n/);
	assert.match(text, /BEGIN:VEVENT/);
	assert.match(text, /DTSTART:20261210T030000Z/);
	assert.match(text, /END:VCALENDAR\r\n$/);
});

test('GET /calendar/export requires authentication and the Student role', async () => {
	const anonymous = await call();
	assert.equal(anonymous.response.status, 401);
	assertMatchesContract('GET', '/calendar/export', 401, anonymous.body);

	const manager = await call('manager');
	assert.equal(manager.response.status, 403);
	assertMatchesContract('GET', '/calendar/export', 403, manager.body);
});

test('GET /calendar/export uses only the authenticated student and ignores owner overrides', async () => {
	const own = await call('student');
	const attemptedOverride = await call('student', 'student-2');
	const otherStudent = await call('student-2');
	const ownText = await own.response.text();
	const overrideText = await attemptedOverride.response.text();
	const otherText = await otherStudent.response.text();

	assert.equal(own.response.status, 200);
	assert.equal(attemptedOverride.response.status, 200);
	assert.equal(otherStudent.response.status, 200);
	assert.match(ownText, /Campus Volunteer Day/);
	assert.doesNotMatch(ownText, /Another Student Private Schedule/);
	assert.match(overrideText, /Campus Volunteer Day/);
	assert.doesNotMatch(overrideText, /Another Student Private Schedule/);
	assert.match(otherText, /Another Student Private Schedule/);
	assert.doesNotMatch(otherText, /Campus Volunteer Day/);
	assert.deepEqual(exportReads, ['student', 'student', 'student-2']);
});

test('GET /calendar/export returns JSON when the source is unavailable', async () => {
	storeUnavailable = true;
	const { response, body } = await call('student');

	assert.equal(response.status, 503);
	assert.equal(response.headers.get('content-type')?.split(';')[0], 'application/json');
	assertMatchesContract('GET', '/calendar/export', 503, body);
	assert.equal(body?.code, 'SERVICE_UNAVAILABLE');
});
