import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test } from 'node:test';
import type { Pool } from 'pg';
import { NotificationRepository } from '../../src/repositories/NotificationRepository.ts';
import { ParticipationNoticeService, verificationNoticeCreator, type VerificationNoticeRecipientSource } from '../../src/services/ParticipationNoticeService.ts';
import { NotificationService } from '../../src/services/NotificationService.ts';
import { hasVerificationNoticeAccess } from '../../src/services/Function7Access.ts';
import { ParticipationReviewService } from '../../src/services/ParticipationReviewService.ts';
import { ParticipationVerificationService } from '../../src/services/ParticipationVerificationService.ts';
import { historicalPolicy, seedConfirmationFixture } from '../helpers/function7C2bFixture.ts';
import { applyNotificationManagementMigrations, applyVerificationNoticeMigration, databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';

const activity = 'F7-ACT';
const anchor = '2026-11-01T12:00:00.000Z';
const reminder = Date.parse('2026-11-05T12:00:00.000Z');
const deadline = Date.parse('2026-11-06T12:00:00.000Z');
const owner: VerificationNoticeRecipientSource = async () => ({ userId: 'f7-manager' });
const policy = async () => [historicalPolicy];
const clock = (ms: number) => () => new Date(ms);

async function setup(t: { after: (cleanup: () => Promise<void>) => void }, withStudent = false, completedAt: string | null = anchor) {
	const fixture = await disposableFunction7Database(databaseUrl!);
	t.after(() => fixture.close());
	await seedConfirmationFixture(fixture.pool, false, completedAt);
	await applyNotificationManagementMigrations(fixture.pool);
	await applyVerificationNoticeMigration(fixture.pool);
	// Explicitly establish the live creator grant used by the scheduler. The
	// earlier fixture only seeded the role defaults, not this authority contract.
	await fixture.pool.query(`UPDATE "User" SET is_active=true WHERE user_id='f7-manager';
		INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
		SELECT 'f7-manager',permission_id,'f7-manager' FROM "Permission" WHERE code='attendance.record'
		ON CONFLICT DO NOTHING`);
	await fixture.pool.query(`UPDATE "Activity" SET title='Hoạt động tình nguyện' WHERE activity_id='F7-ACT';
		INSERT INTO "AttendanceList" (schedule_id,activity_id,is_saved,revision) VALUES (1,'F7-ACT',true,1),(2,'F7-ACT',true,1);`);
	if (withStudent) await fixture.pool.query(`INSERT INTO "AttendanceListMember"
		(schedule_id,activity_id,registration_id,student_id) VALUES (1,'F7-ACT',1,'f7-s1')`);
	const writer = new ParticipationVerificationService(fixture.pool, policy);
	const review = new ParticipationReviewService(fixture.pool, undefined, policy, writer);
	const revision = async () => `"${(await review.proposal('f7-manager', activity, { page: 1, limit: 10 })).revision}"`;
	const confirm = async () => writer.confirm('f7-manager', activity, await revision(), true);
	return { ...fixture, confirm, revision };
}

async function addCompletion(pool: Pool, activityId: string, completedAt: string) {
	await pool.query(`INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
		VALUES ('f7-manager','Activity',$1,'activity.transition','Isolated timing fixture','{"status":"ongoing"}',
		jsonb_build_object('status','completed','completedAt',$2::text))`, [activityId, completedAt]);
}

async function records(pool: Pool) {
	return (await pool.query<{ kind: string; dueAt: Date; recipient: string; message: string; status: string }>(`SELECT
		v.kind, v.due_at AS "dueAt", n.recipient_user_id AS recipient, n.message, d.status
		FROM "VerificationNotice" v JOIN "Notification" n USING (notification_id)
		JOIN "NotificationDelivery" d USING (notification_id) ORDER BY v.due_at`)).rows;
}

test('verification notices use only the creator and require live UC21 access to resolve the activity target', { skip: !databaseUrl }, async t => {
	const { pool } = await setup(t);
	await pool.query(`INSERT INTO "ActivityManage" VALUES ('F7-ACT','f7-other');
		UPDATE "User" SET is_active=false WHERE user_id='f7-manager'`);
	let now = reminder;
	const notices = new ParticipationNoticeService(pool, verificationNoticeCreator, () => new Date(now));
	assert.equal((await notices.evaluate(activity)).state, 'recipient_unavailable');
	await pool.query(`UPDATE "User" SET is_active=true WHERE user_id='f7-manager';
		DELETE FROM "ActivityManage" WHERE activity_id='F7-ACT' AND user_id='f7-manager'`);
	assert.equal((await notices.evaluate(activity)).state, 'recipient_unavailable');
	await pool.query(`INSERT INTO "ActivityManage" VALUES ('F7-ACT','f7-manager');
		DELETE FROM "UserPermission" WHERE user_id='f7-manager' AND permission_id=50`);
	assert.equal((await notices.evaluate(activity)).state, 'recipient_unavailable');
	assert.deepEqual(await records(pool), []);
	await pool.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id) VALUES ('f7-manager',50,'f7-manager')`);
	const queued = await notices.evaluate(activity);
	assert.equal(queued.state, 'queued');
	if (queued.state !== 'queued') throw new Error('Missing notice receipt');
	assert.deepEqual((await records(pool)).map(row => row.recipient), ['f7-manager']);
	const service = new NotificationService(new NotificationRepository(pool));
	assert.deepEqual(await service.resolveNotificationTarget('f7-manager','manager',queued.notificationId),
		{ available:true,href:'/manager/attendance-result/activities/F7-ACT' });
	assert.deepEqual(await service.resolveNotificationTarget('f7-other','manager',queued.notificationId), { kind:'not_found' });
	await pool.query(`DELETE FROM "ActivityManage" WHERE activity_id='F7-ACT' AND user_id='f7-manager'`);
	now = deadline + 1;
	assert.equal((await notices.evaluate(activity)).state, 'recipient_unavailable');
	assert.deepEqual(await service.resolveNotificationTarget('f7-manager','manager',queued.notificationId), { available:false,href:null });
	assert.equal((await records(pool)).length, 1);
});

test('scheduler honors the deadline window, durable deduplication, creator-only recipients, and both languages', { skip: !databaseUrl }, async t => {
	const { pool, schema } = await setup(t);
	await applyVerificationNoticeMigration(pool);
	assert.equal((await pool.query(`SELECT count(*)::int AS n FROM schema_migrations WHERE name='016_function7_verification_notices'`)).rows[0].n, 1);
	let now = reminder - 1;
	const runner = new ParticipationNoticeService(pool, owner, () => new Date(now));
	assert.equal((await runner.runBatch()).results[0].state, 'not_due');
	assert.deepEqual(await records(pool), []);
	now = reminder;
	const concurrent = await Promise.all([runner.runBatch(), new ParticipationNoticeService(pool, owner, clock(now)).runBatch()]);
	assert.deepEqual(concurrent.map(batch => batch.results[0].state).sort(), ['already_queued', 'queued']);
	now = reminder + 1;
	assert.equal((await runner.runBatch()).results[0].state, 'already_queued');
	const child = await promisify(execFile)(process.execPath, ['--experimental-transform-types', '--input-type=module', '-e', `
		import { Pool } from 'pg';
		import { ParticipationNoticeService } from './src/services/ParticipationNoticeService.ts';
		const pool = new Pool({connectionString: process.env.FUNCTION7_TEST_DATABASE_URL, options: '-c search_path=${schema},public'});
		try { console.log(JSON.stringify(await new ParticipationNoticeService(pool, undefined, () => new Date(${now})).runBatch())); }
		finally { await pool.end(); }
	`], { cwd: new URL('../../', import.meta.url) });
	assert.equal(JSON.parse(child.stdout).results[0].state, 'already_queued');
	await pool.query(`INSERT INTO "ActivityManage" VALUES ('F7-ACT','f7-other');
		UPDATE "User" SET is_active=true WHERE user_id='f7-other';
		INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
		SELECT 'f7-other',permission_id,'f7-manager' FROM "Permission" WHERE code='attendance.record'
		ON CONFLICT DO NOTHING`);
	assert.equal(await hasVerificationNoticeAccess(pool, 'f7-other', activity, false), true);
	const other = new ParticipationNoticeService(pool, async () => ({ userId: 'f7-other', language: 'en' }), () => new Date(now));
	const english = new ParticipationNoticeService(pool, async () => ({ userId: 'f7-manager', language: 'en' }), () => new Date(now));
	now = deadline;
	assert.equal((await english.evaluate(activity)).state, 'already_queued');
	assert.equal((await records(pool)).length, 1);
	now++;
	assert.equal((await other.evaluate(activity)).state, 'recipient_unavailable');
	assert.equal((await records(pool)).length, 1);
	assert.equal((await english.evaluate(activity)).state, 'queued');
	assert.equal((await english.evaluate(activity)).state, 'already_queued');
	assert.deepEqual(await records(pool), [
		{ kind: 'reminder', dueAt: new Date(reminder), recipient: 'f7-manager', status: 'pending',
			message: 'Hạn xác minh kết quả tham gia lần đầu cho hoạt động “Hoạt động tình nguyện” là 06/11/2026 19:00 (UTC+7).' },
		{ kind: 'overdue', dueAt: new Date(deadline), recipient: 'f7-manager', status: 'pending',
			message: 'Initial participation verification for “Hoạt động tình nguyện” is overdue. The deadline was 06/11/2026 19:00 (UTC+7).' },
	]);
});

test('missing completion or owner fails closed and a missed reminder produces only an overdue notice', { skip: !databaseUrl }, async t => {
	const { pool } = await setup(t, false, null);
	const current = clock(deadline + 1);
	const runner = new ParticipationNoticeService(pool, owner, current);
	await pool.query(`UPDATE "Activity" SET status='ongoing' WHERE activity_id='F7-ACT'`);
	assert.deepEqual((await runner.runBatch()).results, []);
	await pool.query(`UPDATE "Activity" SET status='completed' WHERE activity_id='F7-ACT'`);
	assert.equal((await runner.evaluate(activity)).state, 'completion_unavailable');
	await pool.query(`INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,capacity,registration_opens_at,
		registration_closes_at,status,created_by_user_id,min_attended_sessions)
		SELECT id,organization_id,title,category_id,semester_id,capacity,registration_opens_at,registration_closes_at,status,
		created_by_user_id,min_attended_sessions FROM "Activity" CROSS JOIN (VALUES ('F7-BAD'),('F7-MICRO')) ids(id) WHERE activity_id='F7-ACT'`);
	await addCompletion(pool, 'F7-BAD', 'unreliable');
	assert.equal((await runner.evaluate('F7-BAD')).state, 'completion_unavailable');
	await addCompletion(pool, 'F7-MICRO', '2026-11-01T12:00:00.000001Z');
	assert.equal((await new ParticipationNoticeService(pool, owner, clock(reminder)).evaluate('F7-MICRO')).state, 'not_due');
	await addCompletion(pool, 'F7-MICRO', anchor);
	assert.equal((await runner.evaluate('F7-MICRO')).state, 'completion_unavailable');
	const firstBatch = await runner.runBatch(null, 1);
	assert.equal(firstBatch.next, activity);
	assert.equal(firstBatch.results[0].state, 'completion_unavailable');
	assert.deepEqual((await runner.runBatch(firstBatch.next)).results.map(result => result.activityId), ['F7-BAD', 'F7-MICRO']);
	await addCompletion(pool, activity, anchor);
	assert.equal((await new ParticipationNoticeService(pool, undefined, current).evaluate(activity)).state, 'recipient_unavailable');
	assert.equal((await new ParticipationNoticeService(pool, async () => ({ userId: 'f7-other' }), current).evaluate(activity)).state, 'recipient_unavailable');
	assert.equal((await new ParticipationNoticeService(pool, async () => ({ userId: 'f7-s1' }), current).evaluate(activity)).state, 'recipient_unavailable');
	assert.deepEqual(await records(pool), []);
	assert.equal((await runner.evaluate(activity)).state, 'queued');
	assert.deepEqual((await records(pool)).map(row => row.kind), ['overdue']);
});

test('an on-time first confirmation after the reminder has opened stops overdue work', { skip: !databaseUrl }, async t => {
	const completedAt = Date.now() - 100 * 3_600_000;
	const { pool, confirm } = await setup(t, true, new Date(completedAt).toISOString());
	const service = new ParticipationNoticeService(pool, owner, clock(completedAt + 100 * 3_600_000));
	assert.equal((await service.evaluate(activity)).state, 'queued');
	assert.equal((await confirm()).summary.initialLate, false);
	const later = new ParticipationNoticeService(pool, owner, clock(completedAt + 120 * 3_600_000 + 1));
	assert.equal((await later.evaluate(activity)).state, 'confirmed');
	assert.deepEqual((await records(pool)).map(row => row.kind), ['reminder']);
});

test('failed notification persistence rolls back all three records and can retry', { skip: !databaseUrl }, async t => {
	const { pool } = await setup(t);
	await pool.query(`CREATE FUNCTION reject_notice_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'isolated pending intent failure'; END $$;
		CREATE TRIGGER reject_notice_delivery BEFORE INSERT ON "NotificationDelivery" FOR EACH ROW EXECUTE FUNCTION reject_notice_delivery()`);
	const runner = new ParticipationNoticeService(pool, owner, clock(reminder));
	const [failed] = (await runner.runBatch()).results;
	assert.equal(failed.state, 'failed');
	assert.equal((await pool.query('SELECT 1 FROM "Notification"')).rowCount, 0);
	assert.equal((await pool.query('SELECT 1 FROM "VerificationNotice"')).rowCount, 0);
	assert.equal((await pool.query('SELECT 1 FROM "NotificationDelivery"')).rowCount, 0);
	await pool.query('DROP TRIGGER reject_notice_delivery ON "NotificationDelivery"');
	assert.equal((await runner.runBatch()).results[0].state, 'queued');
	assert.equal((await records(pool)).length, 1);
});

test('the upstream delivery repository can lease a persisted verification intent without dispatching it', { skip: !databaseUrl }, async t => {
	const { pool } = await setup(t);
	const notices = new ParticipationNoticeService(pool, owner, clock(reminder));
	assert.equal((await notices.evaluate(activity)).state, 'queued');
	assert.equal((await records(pool))[0].status, 'pending');
	const repository = new NotificationRepository(pool);
	const leased = await repository.claimPendingEmailDeliveries(1);
	assert.equal(leased.length, 1);
	assert.equal(leased[0].recipientUserId, 'f7-manager');
	assert.equal(leased[0].attemptCount, 1);
	assert.ok(leased[0].claimToken);
	assert.deepEqual(await repository.claimPendingEmailDeliveries(1), []);
	assert.equal((await notices.evaluate(activity)).state, 'already_queued');
	assert.equal((await records(pool))[0].status, 'retrying');
});

test('a committed empty first version suppresses due work even after attendance changes', { skip: !databaseUrl }, async t => {
	const completedAt = Date.now() - 3_600_000;
	const { pool, confirm } = await setup(t, false, new Date(completedAt).toISOString());
	assert.equal((await new ParticipationNoticeService(pool, owner, clock(completedAt + 3_600_000)).evaluate(activity)).state, 'not_due');
	const published = await confirm();
	assert.equal(published.summary.participantCount, 0);
	assert.equal(published.summary.initialLate, false);
	await pool.query(`UPDATE "Activity" SET min_attended_sessions=2 WHERE activity_id='F7-ACT';
		UPDATE "AttendanceList" SET is_saved=false, revision=revision+1 WHERE schedule_id=2`);
	const due = new ParticipationNoticeService(pool, owner, clock(completedAt + 96 * 3_600_000));
	assert.equal((await due.evaluate(activity)).state, 'confirmed');
	const runner = new ParticipationNoticeService(pool, owner, clock(completedAt + 120 * 3_600_000 + 1));
	assert.equal((await runner.evaluate(activity)).state, 'confirmed');
	assert.deepEqual((await runner.runBatch()).results, []);
	assert.deepEqual(await records(pool), []);
});

test('confirmation winning the Activity lock suppresses the waiting overdue evaluation and preserves an earlier reminder', { skip: !databaseUrl }, async t => {
	const { pool, revision } = await setup(t, true);
	const first = new ParticipationNoticeService(pool, owner, clock(reminder + 1));
	assert.equal((await first.evaluate(activity)).state, 'queued');
	const firstState = await records(pool);
	const etag = await revision();
	const reached = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const writer = new ParticipationVerificationService(pool, async () => { reached.resolve(); await release.promise; return policy(); });
	const confirming = writer.confirm('f7-manager', activity, etag, true);
	await reached.promise;
	const competing = new ParticipationNoticeService(pool, owner, clock(deadline + 1)).evaluate(activity);
	release.resolve();
	assert.equal((await confirming).summary.participantCount, 1);
	assert.equal((await competing).state, 'confirmed');
	await pool.query(`DELETE FROM "AttendanceListMember" WHERE schedule_id=1;
		UPDATE "AttendanceList" SET revision=revision+1 WHERE schedule_id=1`);
	assert.equal((await new ParticipationReviewService(pool).proposal('f7-manager', activity, { page: 1, limit: 10 })).data.activity.resultState, 'pending_reconfirmation');
	assert.equal((await new ParticipationNoticeService(pool, owner, clock(deadline + 2)).evaluate(activity)).state, 'confirmed');
	assert.deepEqual(await records(pool), firstState);
});

test('notice winning the Activity lock is retained when first confirmation commits after it', { skip: !databaseUrl }, async t => {
	const { pool, revision } = await setup(t);
	const etag = await revision();
	const reached = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const runner = new ParticipationNoticeService(pool, async (db, id) => {
		reached.resolve(); await release.promise; return owner(db, id);
	}, clock(deadline + 1));
	const notice = runner.evaluate(activity);
	await reached.promise;
	const confirming = new ParticipationVerificationService(pool, policy).confirm('f7-manager', activity, etag, true);
	release.resolve();
	assert.equal((await notice).state, 'queued');
	const published = await confirming;
	assert.equal(published.summary.version, 1);
	assert.equal(published.summary.initialLate, true);
	assert.equal((await runner.evaluate(activity)).state, 'confirmed');
	assert.deepEqual((await records(pool)).map(row => row.kind), ['overdue']);
});
