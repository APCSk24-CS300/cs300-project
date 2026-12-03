import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Pool } from 'pg';

const secret = 'calendar-performance-test-secret';
const connectionString = process.env.CALENDAR_PERFORMANCE_DATABASE_URL;
const schema = `calendar_performance_${randomUUID().replace(/-/g, '')}`;
process.env.JWT_SECRET = secret;
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { CalendarRepository } = await import('../../src/repositories/CalendarRepository.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore, FakeServiceLinkStore } = await import('../helpers/fakes.ts');
const { FakeRegistrationStore } = await import('../helpers/registrationFakes.ts');

const identityStore = new FakeIdentityStore({
	student: { roles: ['student'], permissions: [] }
}, true);

let adminPool: Pool | undefined;
let benchmarkPool: Pool | undefined;
let server: Server | undefined;
let base: string;
const token = jwt.sign({ sub: 'student' }, secret);

before(async () => {
	if (!connectionString) return;
	adminPool = new Pool({ connectionString });
	await adminPool.query(`CREATE SCHEMA "${schema}"`);
	benchmarkPool = new Pool({ connectionString, options: `-c search_path=${schema}` });
	await benchmarkPool.query(`
		CREATE TABLE "Activity" (
			activity_id TEXT PRIMARY KEY,
			title TEXT NOT NULL,
			status TEXT NOT NULL
		);
		CREATE TABLE "ActivitySchedule" (
			schedule_id BIGINT PRIMARY KEY,
			activity_id TEXT NOT NULL,
			starts_at TIMESTAMPTZ NOT NULL,
			ends_at TIMESTAMPTZ NOT NULL,
			location TEXT,
			access_mode TEXT,
			access_link TEXT
		);
		CREATE TABLE "Registration" (
			registration_id BIGINT PRIMARY KEY,
			activity_id TEXT NOT NULL,
			user_id TEXT NOT NULL,
			status TEXT NOT NULL
		);
		CREATE TABLE "RegistrationSession" (
			registration_id BIGINT NOT NULL,
			schedule_id BIGINT NOT NULL
		);
		CREATE TABLE "ActivityFollow" (
			user_id TEXT NOT NULL,
			activity_id TEXT NOT NULL
		);
		CREATE TABLE "RegistrationParticipationWindow" (
			participation_window_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
			registration_id BIGINT NOT NULL,
			starts_at TIMESTAMPTZ NOT NULL,
			ends_at TIMESTAMPTZ NOT NULL,
			location TEXT,
			access_mode TEXT,
			access_link TEXT
		);
		CREATE INDEX ON "ActivitySchedule" (activity_id);
		CREATE INDEX ON "Registration" (user_id, status);
		CREATE INDEX ON "RegistrationSession" (registration_id, schedule_id);

		INSERT INTO "Activity" (activity_id, title, status)
		SELECT 'activity-' || n, 'Calendar performance activity ' || n, 'published'
		FROM generate_series(1, 1000) AS n;
		INSERT INTO "ActivitySchedule"
			(schedule_id, activity_id, starts_at, ends_at, location, access_mode, access_link)
		SELECT n, 'activity-' || n,
			TIMESTAMPTZ '2027-01-01 08:00:00+07' + n * INTERVAL '2 hours',
			TIMESTAMPTZ '2027-01-01 09:00:00+07' + n * INTERVAL '2 hours',
			'Science Building', 'offline', NULL
		FROM generate_series(1, 1000) AS n;
		INSERT INTO "Registration" (registration_id, activity_id, user_id, status)
		SELECT n, 'activity-' || n, 'student', 'confirmed'
		FROM generate_series(1, 1000) AS n;
		INSERT INTO "RegistrationSession" (registration_id, schedule_id)
		SELECT n, n FROM generate_series(1, 1000) AS n;
	`);
	const calendarStore = new CalendarRepository(benchmarkPool);
	server = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		identityStore,
		settingsSource: new FakeSettingsSource(),
		requestLogStore: new FakeRequestLogStore(),
		serviceLinkStore: new FakeServiceLinkStore(),
		registrationStore: new FakeRegistrationStore(),
		calendarStore,
		quiet: true
	} as any).listen(0, '127.0.0.1');
	await new Promise<void>((resolve) => server!.once('listening', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
	if (server) {
		await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
	}
	await benchmarkPool?.end();
	if (adminPool) {
		try {
			await adminPool.query(`DROP SCHEMA "${schema}" CASCADE`);
		} finally {
			await adminPool.end();
		}
	}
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

test('PostgreSQL-backed calendar endpoints return complete 1,000-entry bodies with p95 <= 2 seconds under 10 concurrent requests', {
	skip: !connectionString && 'Set CALENDAR_PERFORMANCE_DATABASE_URL to run the isolated PostgreSQL benchmark'
}, async (context) => {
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
	context.diagnostic(`PostgreSQL isolated schema (${schema}); GET /calendar p95=${calendarP95.toFixed(1)}ms; GET /calendar/export p95=${exportP95.toFixed(1)}ms`);
	assert.ok(calendarP95 <= 2_000, `GET /calendar p95 ${calendarP95.toFixed(1)}ms exceeds 2 seconds`);
	assert.ok(exportP95 <= 2_000, `GET /calendar/export p95 ${exportP95.toFixed(1)}ms exceeds 2 seconds`);
});
