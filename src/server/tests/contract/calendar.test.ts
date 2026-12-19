import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CalendarSourceEntry } from '../../src/types/Calendar.ts';

process.env.JWT_SECRET = 'calendar-contract-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore, FakeServiceLinkStore } = await import('../helpers/fakes.ts');
const { FakeRegistrationStore } = await import('../helpers/registrationFakes.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

const identityStore = new FakeIdentityStore({
	student1: { roles: ['student'], permissions: [] },
	student2: { roles: ['student'], permissions: [] },
	manager: { roles: ['manager'], permissions: [] },
	admin: { roles: ['administrator'], permissions: [] }
}, true);

function entry(id: string, activityId: string): CalendarSourceEntry {
	return {
		id,
		activityId,
		activityTitle: `Activity ${activityId}`,
		status: 'Confirmed',
		entryType: 'SelectedSession',
		startsAt: '2026-12-10T03:00:00.000Z',
		endsAt: '2026-12-10T04:00:00.000Z',
		location: 'Room 101',
		accessMode: 'offline',
		accessLink: null
	};
}

const entriesByUser: Record<string, CalendarSourceEntry[]> = {
	student1: [entry('student1-session', 'activity-1')],
	student2: [entry('student2-session', 'activity-2')]
};
const reads: string[] = [];
let storeUnavailable = false;
const calendarStore = {
	async listForStudent(userId: string) {
		reads.push(userId);
		if (storeUnavailable) throw new Error('calendar data unavailable');
		return entriesByUser[userId] ?? [];
	},
	async listConfirmedForExport(userId: string) {
		if (storeUnavailable) throw new Error('calendar data unavailable');
		return entriesByUser[userId] ?? [];
	}
};

let server: Server;
let base: string;
const secret = 'calendar-contract-test-secret';
const token = (sub: string) => jwt.sign({ sub }, secret);
const auth = (sub: string) => ({ Authorization: `Bearer ${token(sub)}` });

async function call(sub?: string, query?: Record<string, string>) {
	const url = new URL(`${base}/calendar`);
	for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
	const response = await fetch(url, { headers: sub ? auth(sub) : {} });
	return { status: response.status, body: await response.json() as any };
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
	reads.length = 0;
	storeUnavailable = false;
});

test('GET /calendar returns the documented current-student response', async () => {
	const response = await call('student1');
	assert.equal(response.status, 200);
	assertMatchesContract('GET', '/calendar', 200, response.body);
	assert.deepEqual(response.body.data.entries.map((item: CalendarSourceEntry) => item.id), ['student1-session']);
	assert.deepEqual(reads, ['student1']);
});

test('GET /calendar requires authentication', async () => {
	const response = await call();
	assert.equal(response.status, 401);
	assertMatchesContract('GET', '/calendar', 401, response.body);
});

test('GET /calendar is restricted to Students', async () => {
	const response = await call('manager');
	assert.equal(response.status, 403);
	assertMatchesContract('GET', '/calendar', 403, response.body);
});

test('GET /calendar returns a contract error when calendar data is unavailable', async () => {
	storeUnavailable = true;
	const response = await call('student1');
	assert.equal(response.status, 503);
	assertMatchesContract('GET', '/calendar', 503, response.body);
	assert.equal(response.body.code, 'SERVICE_UNAVAILABLE');
});

test('GET /calendar scopes each response to the authenticated student', async () => {
	const first = await call('student1');
	const second = await call('student2');
	assert.equal(first.status, 200);
	assert.equal(second.status, 200);
	assert.deepEqual(first.body.data.entries.map((item: CalendarSourceEntry) => item.id), ['student1-session']);
	assert.deepEqual(second.body.data.entries.map((item: CalendarSourceEntry) => item.id), ['student2-session']);
	assert.deepEqual(reads, ['student1', 'student2']);
});

test('GET /calendar rejects supplied owner identifiers before reading calendar data', async () => {
	for (const field of ['studentId', 'userId']) {
		const response = await call('student1', { [field]: 'student2' });
		assert.equal(response.status, 400);
		assertMatchesContract('GET', '/calendar', 400, response.body);
		assert.equal(response.body.code, 'VALIDATION_FAILED');
		assert.equal(response.body.errors[0].field, field);
	}
	assert.deepEqual(reads, []);
});
