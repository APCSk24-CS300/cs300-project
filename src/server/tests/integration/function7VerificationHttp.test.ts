import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deadline } from '../helpers/function7Fixtures.ts';
import { databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';
import { function7Http } from '../helpers/function7Http.ts';

test('real review requires activity completion, counts only valid Confirmed evidence and preserves the original instant', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	let now = deadline;
	const http = await function7Http(db.pool, () => now);
	try {
		const path = '/manager/activities/F7-ACT/participation-review';
		await http.call('GET', path, 404, { actor: 'f7-other' });
		await http.call('GET', path, 409);
		await db.pool.query(`UPDATE "Activity" SET status='completed' WHERE activity_id='F7-ACT'`);
		const legacy = await http.call('GET', path, 200);
		assert.equal(legacy.body.data.status, null);
		assert.equal(legacy.body.data.deadlineAt, null);
		assert.ok(legacy.body.data.blockers.includes('COMPLETION_ANCHOR_UNAVAILABLE'));
		await db.pool.query(`
			INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id) VALUES
				('F7-ACT',1,1,'attended','f7-manager'),('F7-ACT',2,1,'attended','f7-manager'),
				('F7-ACT',1,2,'absent','f7-manager'),('F7-ACT',1,3,'attended','f7-manager');
			UPDATE "Activity" SET status='ongoing' WHERE activity_id='F7-ACT';
		`);
		const { ManagerActivityRepository } = await import('../../src/repositories/ManagerActivityRepository.ts');
		const owner = new ManagerActivityRepository(db.pool);
		const transition = await owner.transition('F7-ACT', 'completed', null, 'f7-manager');
		assert.equal(transition.kind, 'ok');
		const anchor = (await db.pool.query(`SELECT occurred_at FROM "AuditLog" WHERE action='activity.transition'`)).rows[0].occurred_at as Date;
		now = new Date(anchor.getTime() + 120 * 3600_000);
		const pending = await http.call('GET', path, 200);
		assert.equal(pending.body.data.completedAt, anchor.toISOString());
		assert.equal(pending.body.data.deadlineAt, now.toISOString());
		assert.equal(pending.body.data.status, 'pending_verification');
		assert.equal(pending.body.data.counts.confirmed, 2);
		assert.deepEqual(pending.body.data.candidates.items.map((row: { registrationId: string; eligibleAttendedCount: number }) =>
			[row.registrationId, row.eligibleAttendedCount]), [['1', 1]]);
		now = new Date(now.getTime() + 1);
		const overdue = await http.call('GET', path, 200);
		assert.equal(overdue.body.data.status, 'overdue');
		assert.deepEqual(overdue.body.data.blockers, ['SCORING_CONFIGURATION_REQUIRED']);
		assert.equal(overdue.etag, pending.etag);
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "Participation"')).rows[0].n, 0);
	} finally {
		await http.close();
		await db.close();
	}
});

test('session evidence distinguishes explicit selections, represented required links and unavailable evidence', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	const http = await function7Http(db.pool, () => deadline);
	try {
		const roster = (session: number) => http.call('GET', `/manager/activities/F7-ACT/sessions/${session}/attendance`, 200);
		const review = () => http.call('GET', '/manager/activities/F7-ACT/participation-review', 200);
		await db.pool.query(`UPDATE "Activity" SET status='completed' WHERE activity_id='F7-ACT'`);
		await db.pool.query(`INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id)
			VALUES ('F7-ACT',2,1,'attended','f7-manager'),('F7-ACT',2,2,'attended','f7-manager')`);

		// Only registration 2 selected session 2. Historical attendance alone cannot add a roster entry.
		assert.deepEqual((await roster(2)).body.data.roster.items.map((row: { registrationId: string }) => row.registrationId), ['2']);
		assert.deepEqual((await review()).body.data.candidates.items.map((row: { registrationId: string }) => row.registrationId), ['2']);

		// When both links are explicitly represented, the full required-session roster can be used.
		await db.pool.query(`INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id) VALUES ('F7-ACT',1,2)`);
		assert.deepEqual((await roster(2)).body.data.roster.items.map((row: { registrationId: string }) => row.registrationId), ['1', '2']);

		await db.pool.query(`DELETE FROM "RegistrationSession" WHERE registration_id=2`);
		const unavailable = (await roster(2)).body.data;
		assert.equal(unavailable.evidenceStatus, 'unavailable');
		assert.deepEqual(unavailable.roster.items, []);
		const reviewWithGap = (await review()).body.data;
		assert.equal(reviewWithGap.counts.unavailable, 1);
		assert.ok(reviewWithGap.blockers.includes('ATTENDANCE_EVIDENCE_UNAVAILABLE'));
		assert.deepEqual(reviewWithGap.candidates.items.map((row: { registrationId: string }) => row.registrationId), ['1']);
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "Attendance"')).rows[0].n, 2);

		// Single scheduled session still requires its explicit registration link.
		await db.pool.query(`
			DELETE FROM "Attendance";
			DELETE FROM "RegistrationSession" WHERE schedule_id=2;
			DELETE FROM "ActivitySchedule" WHERE schedule_id=2;
			INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id) VALUES ('F7-ACT',2,1);
		`);
		assert.equal((await roster(1)).body.data.roster.items.length, 2);
		// With no scheduled links or owner-provided window evidence, the review cannot infer attendance.
		await db.pool.query(`DELETE FROM "RegistrationSession"; DELETE FROM "ActivitySchedule"`);
		const noEvidence = (await review()).body.data;
		assert.equal(noEvidence.counts.unavailable, 2);
		assert.deepEqual(noEvidence.candidates.items, []);
		assert.ok(noEvidence.blockers.includes('ATTENDANCE_EVIDENCE_UNAVAILABLE'));
	} finally {
		await http.close();
		await db.close();
	}
});
