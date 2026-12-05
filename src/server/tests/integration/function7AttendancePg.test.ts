import assert from 'node:assert/strict';
import { test } from 'node:test';
import { function7StudentIdentity } from '../../src/services/Function7Access.ts';
import { AttendanceService } from '../../src/services/AttendanceService.ts';
import { databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';

const context = { activityId: 'F7-ACT', sessionId: '1', intent: 'record' } as const;
const actor = 'f7-manager';

test('real PostgreSQL serializes absent and existing rows, preserves history and rolls back audit failures', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	try {
		assert.equal(await function7StudentIdentity(db.pool, 'f7-s1', ['participation.read_own']), 'f7-s1');
		await assert.rejects(function7StudentIdentity(db.pool, actor, ['score.read_own']), { code: 'FORBIDDEN' });
		const service = new AttendanceService(db.pool, 20);
		const create = (state: 'attended' | 'absent') => service.create(actor, context, [{ registrationId: '1', attendanceState: state }], 'Manual');
		const confirm = (preview: Awaited<ReturnType<typeof create>>) =>
			service.confirm(actor, preview.data.previewId, preview.etag, ['1']);
		const roster = await service.roster(actor, context.activityId, context.sessionId, { page: 1, limit: 10 });
		assert.deepEqual(roster.roster.items.map(row => [row.registrationId, row.attendanceState]), [['1', 'no_information'], ['2', 'no_information']]);

		// Force both transactions to their common Activity lock before releasing it.
		async function race(stateA: 'attended' | 'absent', stateB: 'attended' | 'absent') {
			const [a, b] = await Promise.all([create(stateA), create(stateB)]);
			const barrier = await db.pool.connect();
			await barrier.query('BEGIN');
			await barrier.query(`SELECT 1 FROM "Activity" WHERE activity_id = 'F7-ACT' FOR UPDATE`);
			const competing = Promise.allSettled([confirm(a), confirm(b)]);
			try {
				const until = Date.now() + 5000;
				while (true) {
					await barrier.query('SELECT pg_stat_clear_snapshot()');
					const { rows } = await barrier.query(`SELECT count(*)::int AS waiting FROM pg_stat_activity
						WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%SELECT organization_id::text, status%'
						AND pid <> pg_backend_pid()`);
					if (rows[0].waiting >= 2) break;
					if (Date.now() >= until) throw new Error('Both confirmations did not reach the lock barrier');
					await new Promise(resolve => setTimeout(resolve, 20));
				}
			} finally {
				await barrier.query('ROLLBACK');
				barrier.release();
			}
			return { a, b, results: await competing };
		}
		const missing = await race('attended', 'absent');
		assert.equal(missing.results.filter(result => result.status === 'fulfilled').length, 1);
		const rejected = missing.results.find(result => result.status === 'rejected');
		assert.ok(rejected?.status === 'rejected');
		assert.equal(rejected.reason.code, 'STALE_PREVIEW');
		const winner = missing.results[0].status === 'fulfilled' ? missing.a : missing.b;
		const [first, repeated] = await Promise.all([confirm(winner), confirm(winner)]);
		assert.deepEqual(first, repeated);
		const current = (await db.pool.query('SELECT status, revision FROM "Attendance"')).rows[0];
		assert.equal(current.revision, '1');
		const otherState = current.status === 'attended' ? 'absent' : 'attended';
		const existing = await race(otherState, otherState);
		assert.equal(existing.results.filter(result => result.status === 'fulfilled').length, 1);
		const existingRejection = existing.results.find(result => result.status === 'rejected');
		assert.ok(existingRejection?.status === 'rejected');
		assert.equal(existingRejection.reason.code, 'STALE_PREVIEW');

		const rollback = await service.create(actor, context, [
			{ registrationId: '1', attendanceState: current.status },
			{ registrationId: '2', attendanceState: 'attended' },
		], 'Manual');
		await db.pool.query(`
			CREATE FUNCTION fail_second_audit() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN
				IF NEW.entity_type = 'Attendance' AND NEW.entity_id = '1:2' THEN RAISE EXCEPTION 'test failure'; END IF;
				RETURN NEW;
			END $$;
			CREATE TRIGGER fail_second BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_second_audit();
		`);
		await assert.rejects(service.confirm(actor, rollback.data.previewId, rollback.etag, ['1', '2']), /test failure/);
		const state = (await db.pool.query('SELECT status, revision FROM "Attendance"')).rows;
		assert.deepEqual(state, [{ status: otherState, revision: '2' }]);
		assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE action = 'attendance.record'`)).rows[0].n, 2);
		assert.equal((await service.get(actor, rollback.data.previewId, { page: 1, limit: 10 })).data.state, 'review');
		await db.pool.query(`UPDATE "Registration" SET status='cancelled' WHERE registration_id=1`);
		const refreshed = await service.roster(actor, context.activityId, context.sessionId, { page: 1, limit: 10 });
		assert.deepEqual(refreshed.roster.items.map(row => row.registrationId), ['2']);
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "Attendance"')).rows[0].n, 1);
	} finally {
		await db.close();
	}
});

test('attendance normalization refuses ambiguous identifiers at the service boundary', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	try {
		const service = new AttendanceService(db.pool, 20);
		const reviewed = await service.create(actor, context, [
			{ registrationId: '1', studentNumber: 'f7-s2', attendanceState: 'attended' },
			{ registrationId: '2', studentNumber: 'f7-s2', attendanceState: 'attended' },
		], 'Ambiguous identifiers');
		assert.equal(reviewed.data.counts.ready, 0);
		assert.deepEqual(reviewed.data.rows.items.map(row => row.issues[0]?.code), ['INVALID_IDENTIFIER', 'INVALID_IDENTIFIER']);
		await assert.rejects(service.confirm(actor, reviewed.data.previewId, reviewed.etag, ['1']), { status: 422 });
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "Attendance"')).rows[0].n, 0);
	} finally {
		await db.close();
	}
});
