import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CalendarSourceEntry } from '../../src/types/Calendar.ts';

const secret = 'calendar-performance-test-secret';
process.env.JWT_SECRET = secret;
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore, FakeServiceLinkStore } = await import('../helpers/fakes.ts');
const { FakeRegistrationStore } = await import('../helpers/registrationFakes.ts');

const entries: CalendarSourceEntry[] = Array.from({ length: 1_000 }, (_, index) => {
	const startsAt = new Date(Date.UTC(2027, 0, 1, 0, index * 2)).toISOString();
	const endsAt = new Date(Date.parse(startsAt) + 60 * 60 * 1_000).toISOString();
	return {
		id: `registration-${index}-session-${index}`,
		activityId: `activity-${index}`,
		activityTitle: `Calendar performance activity ${index}`,
		status: 'Confirmed',
		entryType: 'SelectedSession',
		startsAt,
		endsAt,
		location: 'Science Building',
		accessMode: 'offline',
		accessLink: null
	};
});

const identityStore = new FakeIdentityStore({
	student: { roles: ['student'], permissions: [] }
}, true);
const calendarStore = {
	async listForStudent() { return entries; },
	async listConfirmedForExport() { return entries; }
};

let server: Server;
let base: string;
const token = jwt.sign({ sub: 'student' }, secret);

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

async function concurrentLatencies(path: string, verifyBody: (response: Response) => Promise<void>): Promise<number[]> {
	const requests = Array.from({ length: 10 }, async () => {
		const startedAt = performance.now();
		const response = await fetch(`${base}${path}`, {
			headers: { Authorization: `Bearer ${token}` }
		});
		assert.equal(response.status, 200);
		await verifyBody(response);
		return performance.now() - startedAt;
	});
	return Promise.all(requests);
}

function p95(latencies: number[]): number {
	const sorted = [...latencies].sort((a, b) => a - b);
	return sorted[Math.ceil(sorted.length * 0.95) - 1]!;
}

test('calendar endpoints return complete 1,000-entry bodies with p95 <= 2 seconds under 10 concurrent requests', async (context) => {
	assert.equal(entries.length, 1_000);
	const calendarLatencies = await concurrentLatencies('/calendar', async (response) => {
		const body = await response.json() as { data: { entries: unknown[] } };
		assert.equal(body.data.entries.length, 1_000);
	});
	const exportLatencies = await concurrentLatencies('/calendar/export', async (response) => {
		const body = await response.text();
		assert.equal((body.match(/BEGIN:VEVENT/g) ?? []).length, 1_000);
	});

	const calendarP95 = p95(calendarLatencies);
	const exportP95 = p95(exportLatencies);
	context.diagnostic(`GET /calendar p95=${calendarP95.toFixed(1)}ms; GET /calendar/export p95=${exportP95.toFixed(1)}ms`);
	assert.ok(calendarP95 <= 2_000, `GET /calendar p95 ${calendarP95.toFixed(1)}ms exceeds 2 seconds`);
	assert.ok(exportP95 <= 2_000, `GET /calendar/export p95 ${exportP95.toFixed(1)}ms exceeds 2 seconds`);
});
