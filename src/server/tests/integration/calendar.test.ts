import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CalendarEntry, CalendarEntryStatus, CalendarEntryType, CalendarSourceEntry } from '../../src/types/Calendar.ts';

process.env.JWT_SECRET = 'calendar-integration-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore, FakeServiceLinkStore } = await import('../helpers/fakes.ts');
const { FakeRegistrationStore } = await import('../helpers/registrationFakes.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

const identityStore = new FakeIdentityStore({
	student: { roles: ['student'], permissions: [] }
}, true);

function entry(
	id: string,
	status: CalendarEntryStatus,
	startsAt: string,
	endsAt: string,
	entryType: CalendarEntryType = 'SelectedSession'
): CalendarSourceEntry {
	return {
		id,
		activityId: `activity-${id}`,
		activityTitle: `Activity ${id}`,
		status,
		entryType,
		startsAt,
		endsAt,
		location: 'Room 101',
		accessMode: 'offline',
		accessLink: null
	};
}

const entries: CalendarSourceEntry[] = [
	entry('confirmed-overlap-a', 'Confirmed', '2026-12-10T03:00:00.000Z', '2026-12-10T04:00:00.000Z'),
	entry('confirmed-overlap-b', 'Confirmed', '2026-12-10T03:30:00.000Z', '2026-12-10T04:30:00.000Z'),
	entry('confirmed-adjacent', 'Confirmed', '2026-12-10T04:30:00.000Z', '2026-12-10T05:00:00.000Z'),
	entry('waitlisted-overlap', 'Waitlisted', '2026-12-10T03:15:00.000Z', '2026-12-10T03:45:00.000Z'),
	entry('followed-overlap', 'Followed', '2026-12-10T03:15:00.000Z', '2026-12-10T03:45:00.000Z'),
	entry('confirmed-multi-date', 'Confirmed', '2026-12-15T03:00:00.000Z', '2026-12-17T05:00:00.000Z', 'ParticipationWindow'),
	entry('confirmed-within-window', 'Confirmed', '2026-12-16T03:00:00.000Z', '2026-12-16T04:00:00.000Z')
];

const calendarStore = {
	async listForStudent() { return entries; },
	async listConfirmedForExport() { return entries.filter((item) => item.status === 'Confirmed'); }
};

let server: Server;
let base: string;
const token = (sub: string) => jwt.sign({ sub }, 'calendar-integration-test-secret');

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

test('GET /calendar includes eligible statuses and marks conflicts only between overlapping Confirmed entries', async () => {
	const sourceSnapshot = entries.map((item) => ({ ...item }));
	const response = await fetch(`${base}/calendar`, { headers: { Authorization: `Bearer ${token('student')}` } });
	assert.equal(response.status, 200);
	const body = await response.json() as { success: boolean, data: { entries: CalendarEntry[] } };
	assertMatchesContract('GET', '/calendar', 200, body);
	assert.deepEqual(body.data.entries.map((item) => item.id).sort(), [
		'confirmed-overlap-a', 'confirmed-overlap-b', 'confirmed-adjacent', 'waitlisted-overlap',
		'followed-overlap', 'confirmed-multi-date', 'confirmed-within-window'
	].sort());
	const byId = Object.fromEntries(body.data.entries.map((item) => [item.id, item]));
	assert.equal(byId['confirmed-overlap-a']?.conflict, true);
	assert.equal(byId['confirmed-overlap-b']?.conflict, true);
	assert.equal(byId['confirmed-adjacent']?.conflict, false);
	assert.equal(byId['waitlisted-overlap']?.conflict, false);
	assert.equal(byId['followed-overlap']?.conflict, false);
	assert.deepEqual(
		[byId['confirmed-multi-date']?.startsAt, byId['confirmed-multi-date']?.endsAt, byId['confirmed-multi-date']?.conflict],
		['2026-12-15T03:00:00.000Z', '2026-12-17T05:00:00.000Z', true]
	);
	assert.equal(byId['confirmed-within-window']?.conflict, true);
	assert.deepEqual(entries, sourceSnapshot, 'calendar reads must not mutate source records');
});
