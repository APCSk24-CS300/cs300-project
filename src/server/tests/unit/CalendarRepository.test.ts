import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendarRepository } from '../../src/repositories/CalendarRepository.ts';

type Reply = { rows: Record<string, unknown>[] } | Error;

function scriptedPool(rules: [RegExp, Reply][]) {
	const calls: { sql: string, params?: unknown[] }[] = [];
	const pool = {
		query: async (sql: string, params?: unknown[]) => {
			calls.push({ sql, params });
			const rule = rules.find(([pattern]) => pattern.test(sql));
			if (!rule) return { rows: [] };
			if (rule[1] instanceof Error) throw rule[1];
			return rule[1];
		}
	};
	return { pool: pool as any, calls };
}

const sessionRow = (overrides: Record<string, unknown> = {}) => ({
	id: 'registration:15:schedule:20',
	activity_id: 'activity-1',
	activity_title: 'Volunteer Day',
	status: 'confirmed',
	entry_type: 'SelectedSession',
	starts_at: new Date('2026-12-10T03:00:00.000Z'),
	ends_at: new Date('2026-12-10T05:00:00.000Z'),
	location: 'Science Building',
	access_mode: 'hybrid',
	access_link: 'https://meet.example.edu/event',
	...overrides
});

test('calendar repository combines owner-scoped sessions, followed schedules, and confirmed windows', async () => {
	const registrations = [
		sessionRow(),
		sessionRow({ id: 'registration:16:schedule:21', status: 'waitlisted', starts_at: new Date('2026-12-12T03:00:00Z') })
	];
	const followed = [sessionRow({
		id: 'follow:student-1:activity:activity-2:schedule:22',
		activity_id: 'activity-2',
		status: 'Followed',
		entry_type: 'ParticipationWindow',
		starts_at: new Date('2026-12-11T03:00:00Z')
	})];
	const windows = [sessionRow({
		id: 'registration:17:window:31',
		status: 'confirmed',
		entry_type: 'ParticipationWindow',
		starts_at: new Date('2026-12-13T03:00:00Z'),
		ends_at: new Date('2026-12-13T05:00:00Z'),
		location: 'Online'
	})];
	const { pool, calls } = scriptedPool([
		[/FROM "Registration" r/, { rows: registrations }],
		[/FROM "ActivityFollow" f/, { rows: followed }],
		[/FROM "RegistrationParticipationWindow" pw/, { rows: windows }]
	]);

	const entries = await new CalendarRepository(pool).listForStudent('student-1');

	assert.deepEqual(entries.map(({ status, entryType }) => [status, entryType]), [
		['Confirmed', 'SelectedSession'],
		['Followed', 'ParticipationWindow'],
		['Waitlisted', 'SelectedSession'],
		['Confirmed', 'ParticipationWindow']
	]);
	const windowEntry = entries.find((entry) => entry.id === 'registration:17:window:31');
	assert.equal(windowEntry?.startsAt, '2026-12-13T03:00:00.000Z');
	assert.equal(windowEntry?.endsAt, '2026-12-13T05:00:00.000Z');
	assert.equal(windowEntry?.location, 'Online');
	assert.equal(windowEntry?.accessMode, 'hybrid');
	assert.equal(windowEntry?.accessLink, 'https://meet.example.edu/event');
	assert.deepEqual(calls.map((call) => call.params?.[0]), ['student-1', 'student-1', 'student-1']);
	assert.ok(calls.every(({ sql }) => sql.includes("a.status IN ('published', 'ongoing', 'completed')")));
	assert.match(calls[0]!.sql, /r\.status = ANY\(\$2::text\[\]\)/);
	assert.match(calls[0]!.sql, /NOT EXISTS \(SELECT 1 FROM "RegistrationSession" rs WHERE rs\.registration_id = r\.registration_id\)/);
	assert.match(calls[0]!.sql, /NOT EXISTS \(\s*SELECT 1 FROM "RegistrationParticipationWindow" pw/);
	assert.match(calls[0]!.sql, /r\.status <> 'confirmed' OR NOT EXISTS/);
	assert.match(calls[2]!.sql, /r\.status = 'confirmed'/);
	assert.match(calls[2]!.sql, /pw\.starts_at, pw\.ends_at/);
	assert.match(calls[2]!.sql, /a\.status IN \('published', 'ongoing', 'completed'\)/);
});

test('calendar repository propagates database failures', async () => {
	const { pool } = scriptedPool([[ /FROM "Registration" r/, new Error('database unavailable') ]]);

	await assert.rejects(new CalendarRepository(pool).listForStudent('student-1'), /database unavailable/);
});

test("calendar export source reads only the current student's Confirmed, eligible schedules", async () => {
	const { pool, calls } = scriptedPool([
		[/FROM "Registration" r/, { rows: [sessionRow()] }],
		[/FROM "RegistrationParticipationWindow" pw/, { rows: [sessionRow({
			id: 'registration:16:window:32',
			entry_type: 'ParticipationWindow'
		})] }]
	]);
	const entries = await new CalendarRepository(pool).listConfirmedForExport('student-1');

	assert.equal(entries.length, 2);
	assert.deepEqual(calls[0]?.params, ['student-1', ['confirmed']]);
	assert.deepEqual(calls[1]?.params, ['student-1']);
	assert.match(calls[0]!.sql, /r\.user_id = \$1/);
	assert.match(calls[0]!.sql, /r\.status = ANY\(\$2::text\[\]\)/);
	assert.match(calls[0]!.sql, /a\.status IN \('published', 'ongoing', 'completed'\)/);
	assert.match(calls[0]!.sql, /JOIN "ActivitySchedule" s ON s\.activity_id = r\.activity_id/);
	assert.match(calls[0]!.sql, /EXISTS \(SELECT 1 FROM "RegistrationSession" rs/);
	assert.match(calls[0]!.sql, /NOT EXISTS \(\s*SELECT 1 FROM "RegistrationParticipationWindow" pw/);
	assert.match(calls[1]!.sql, /r\.user_id = \$1/);
	assert.match(calls[1]!.sql, /r\.status = 'confirmed'/);
	assert.doesNotMatch(calls[0]!.sql, /FROM "ActivityFollow"/);
});
