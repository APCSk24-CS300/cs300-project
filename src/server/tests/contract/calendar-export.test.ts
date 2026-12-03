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

let storeUnavailable = false;
const calendarStore = {
	async listForStudent() { return []; },
	async listConfirmedForExport() {
		if (storeUnavailable) throw new Error('calendar export source unavailable');
		return [confirmedEntry];
	}
};

let server: Server;
let base: string;
const secret = 'calendar-export-contract-test-secret';
const token = (sub: string) => jwt.sign({ sub }, secret);

async function call(sub?: string) {
	const response = await fetch(`${base}/calendar/export`, {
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

test('GET /calendar/export returns JSON when the source is unavailable', async () => {
	storeUnavailable = true;
	const { response, body } = await call('student');

	assert.equal(response.status, 503);
	assert.equal(response.headers.get('content-type')?.split(';')[0], 'application/json');
	assertMatchesContract('GET', '/calendar/export', 503, body);
	assert.equal(body?.code, 'SERVICE_UNAVAILABLE');
});
