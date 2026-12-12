import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Pool } from 'pg';
import { ParticipationNoticeService } from '../../src/services/ParticipationNoticeService.ts';
import { ParticipationVerificationService } from '../../src/services/ParticipationVerificationService.ts';
import { historicalPolicy, seedConfirmationFixture } from '../helpers/function7C2bFixture.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { applyVerificationNoticeMigration, databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';

const activity = '/manager/attendance-result/activities/F7-ACT';
const sql = (path: string) => readFile(new URL(`../../../${path}`, import.meta.url), 'utf8');
const numbered = 'db/migrations/017_function7_official_ai_readers.sql';
const equivalent = 'supabase/pending/20261207090000_db_017_function7_official_ai_readers.sql';
const migrationFiles = [
	'012_function7_attendance_lists', '013_function7_participation_versions', '014_function7_activity_award_claims',
	'015_function7_participation_replays', '016_function7_verification_notices', '017_function7_official_ai_readers',
];

test('populated Function 7 upgrade, direct replay and failed AI migration preserve legacy rows and ledger', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7Database(databaseUrl!, false, false);
	t.after(() => db.close());
	const baselineAi = await sql('db/ai_schema.sql');
	for (const name of ['ai_my_registration_v', 'ai_my_score_v']) {
		const view = baselineAi.match(new RegExp(`CREATE OR REPLACE VIEW ${name}\\b[^;]+;`));
		assert.ok(view);
		await db.pool.query(view[0]);
	}
	await db.pool.query(`INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id)
		VALUES ('F7-ACT',1,1,'attended','f7-manager');
		INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (1,'f7-manager');
		INSERT INTO "ScoreCriterion" (code,name) VALUES ('F7-E2','Retained criterion');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
		VALUES (1,1,'2026-09-01',1,0,20,100);
		INSERT INTO "TrainingScore" (participation_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
		VALUES (1,1,1,1,7,7,7,'f7-manager')`);
	const retained = async () => (await db.pool.query(`SELECT
		ARRAY(SELECT to_jsonb(a) FROM "Attendance" a ORDER BY schedule_id,registration_id) AS attendance,
		ARRAY(SELECT to_jsonb(p) FROM "Participation" p ORDER BY participation_id) AS participation,
		ARRAY(SELECT to_jsonb(s) FROM "TrainingScore" s ORDER BY score_id) AS scores`)).rows[0];
	const before = await retained();
	const apply = async (name: string) => db.pool.query(await sql(`db/migrations/${name}.sql`));
	for (const name of migrationFiles.slice(0, 2)) await apply(name);
	const viewDefinition = async () => (await db.pool.query(`SELECT pg_get_viewdef('ai_my_registration_v'::regclass) AS definition`)).rows[0].definition;
	const originalView = await viewDefinition();
	const client = await db.pool.connect();
	try {
		await assert.rejects(client.query(await sql(numbered)), { code: '42P01' }); // The score-claim relation is still absent.
	} finally {
		await client.query('ROLLBACK');
		client.release();
	}
	assert.equal(await viewDefinition(), originalView);
	assert.equal((await db.pool.query(`SELECT FROM schema_migrations WHERE name=$1`, [migrationFiles[5]])).rowCount, 0);
	for (const name of migrationFiles.slice(2)) await apply(name);
	assert.notEqual(await viewDefinition(), originalView);
	const ledger = async () => (await db.pool.query(`SELECT name,applied_at FROM schema_migrations WHERE name ~ '^01[2-7]_' ORDER BY name`)).rows;
	const applied = await ledger();
	assert.deepEqual(applied.map(row => row.name), migrationFiles);
	assert.equal(await sql(numbered), await sql(equivalent));
	for (const name of migrationFiles) await apply(name);
	await db.pool.query(await sql(equivalent));
	assert.deepEqual(await ledger(), applied);
	assert.deepEqual(await retained(), before);
	assert.deepEqual((await db.pool.query(`SELECT user_id,points_awarded FROM ai_my_score_v`)).rows,
		[{ user_id: 'f7-s1', points_awarded: '7.00' }]);
	assert.equal((await db.pool.query(`SELECT FROM "AttendanceList"`)).rowCount, 0);
	assert.equal((await db.pool.query(`SELECT FROM "ParticipationListVersion"`)).rowCount, 0);
});

async function restrictedRuntime(db: Awaited<ReturnType<typeof disposableFunction7Database>>, base: string) {
	// Role names and the password come only from disposable fixture identifiers and random hex.
	const role = `${db.schema}_api`;
	const password = randomBytes(24).toString('hex');
	await db.pool.query(`CREATE ROLE ${role} LOGIN NOINHERIT PASSWORD '${password}'`);
	const connection = new URL(base);
	connection.username = role;
	connection.password = password;
	const pool = new Pool({ connectionString: connection.toString(), options: `-c search_path=${db.schema},public` });
	const close = async () => {
		await pool.end();
		await db.pool.query(`DROP OWNED BY ${role}; DROP ROLE ${role}`);
	};
	try {
		await db.pool.query(`GRANT USAGE ON SCHEMA ${db.schema} TO ${role};
			GRANT SELECT ON "User","UserRole","Role","UserPermission","RoleAllowedPermission","Permission","Manager","Student","Faculty","Semester",
				"Organization","OrganizationMember","ActivityCategory","ScoreCriterion","Activity","ActivityManage","ActivitySchedule","Registration",
				"RegistrationSession","Attendance","AttendanceList","AttendanceListMember","ImportSession","AuditLog","ActivityScore",
				"ScoringPolicyVersion","Participation","TrainingScore","ActivityAwardCandidate","ActivityScoreAwardClaim","Appeal",
				"Recognition","ScoreChange","ScoreAdjustment","ParticipationListVersion","ParticipationConfirmationReplay",
				"VerificationNotice","Notification" TO ${role};
			GRANT INSERT, UPDATE ON "AttendanceList", "ImportSession" TO ${role};
			GRANT INSERT, DELETE ON "AttendanceListMember" TO ${role};
			GRANT INSERT ON "AuditLog","Participation","TrainingScore","ActivityScoreAwardClaim","ParticipationListVersion",
				"ParticipationConfirmationReplay","Notification","NotificationDelivery","VerificationNotice" TO ${role};
			GRANT UPDATE (invalidated_at) ON "Participation" TO ${role};
			GRANT UPDATE (score_id) ON "TrainingScore" TO ${role};
			GRANT UPDATE (version) ON "User", "Role", "Activity", "ScoringPolicyVersion" TO ${role};
			GRANT UPDATE (semester_id) ON "Semester" TO ${role};
			GRANT UPDATE (role_id) ON "UserRole", "RoleAllowedPermission" TO ${role};
			GRANT UPDATE (user_id) ON "UserPermission" TO ${role};
			GRANT UPDATE (permission_id) ON "Permission" TO ${role};
			GRANT UPDATE (organization_id) ON "Organization", "OrganizationMember" TO ${role};
			GRANT UPDATE (activity_id) ON "ActivityManage", "ActivityScore" TO ${role};
			GRANT UPDATE (change_id) ON "ScoreChange" TO ${role};
			GRANT UPDATE (adjustment_id) ON "ScoreAdjustment" TO ${role};
			GRANT UPDATE (appeal_id) ON "Appeal" TO ${role};
			GRANT USAGE ON "AuditLog_audit_id_seq", "Participation_participation_id_seq", "TrainingScore_score_id_seq",
				"Notification_notification_id_seq", "NotificationDelivery_delivery_id_seq" TO ${role};`);
		const identity = (await pool.query(`SELECT current_user AS name, rolsuper, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname=current_user`)).rows[0];
		assert.deepEqual(identity, { name: role, rolsuper: false, rolcreaterole: false, rolbypassrls: false });
		return { pool, close };
	} catch (error) {
		await close();
		throw error;
	}
}

test('restricted runtime supports UC-21 and denies unauthorized reads, writes and deprecated alternatives', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7Database(databaseUrl!);
	let closeRuntime: (() => Promise<void>) | undefined;
	let closeHttp: (() => Promise<void>) | undefined;
	t.after(async () => {
		try { await closeHttp?.(); }
		finally {
			try { await closeRuntime?.(); }
			finally { await db.close(); }
		}
	});
	await seedConfirmationFixture(db.pool, true);
	await applyVerificationNoticeMigration(db.pool);
	const runtime = await restrictedRuntime(db, databaseUrl!);
	closeRuntime = runtime.close;
	const policy = async () => [historicalPolicy];
	const verification = new ParticipationVerificationService(runtime.pool, policy);
	const http = await function7Http(runtime.pool, undefined, policy, verification);
	closeHttp = http.close;
	const proposal = () => http.call('GET', activity + '/proposal', 200);
	const save = async (session: number, registrationIds: string[]) => {
		const draft = await http.call('POST', `${activity}/sessions/${session}/previews`, 201, { data: { operation: 'create', registrationIds } });
		await http.call('POST', `/manager/attendance-result/previews/${draft.body.data.previewId}/confirm`, 200,
			{ data: { confirmed: true }, etag: draft.etag });
	};
	await http.call('GET', activity, 401, { actor: null });
	await http.call('GET', activity, 404, { actor: 'f7-other' });
	await http.call('GET', activity, 403, { actor: 'f7-s1' });
	await http.call('GET', '/participation/me/2', 404, { actor: 'f7-s1' });
	const draft = await http.call('POST', activity + '/sessions/1/previews', 201,
		{ data: { operation: 'create', registrationIds: ['1'] } });
	const draftPath = `/manager/attendance-result/previews/${draft.body.data.previewId}`;
	await http.call('GET', draftPath, 404, { actor: 'f7-other' });
	await db.pool.query(`DELETE FROM "UserPermission" WHERE user_id='f7-manager' AND permission_id=50`);
	await http.call('GET', draftPath, 403);
	await http.call('POST', draftPath + '/confirm', 403, { data: { confirmed: true }, etag: draft.etag });
	assert.equal((await db.pool.query('SELECT FROM "AttendanceList"')).rowCount, 0);
	await db.pool.query(`INSERT INTO "UserPermission" (user_id,permission_id) VALUES ('f7-manager',50)`);
	await http.call('POST', draftPath + '/confirm', 200, { data: { confirmed: true }, etag: draft.etag });
	await save(2, []);
	const review = await proposal();
	assert.equal(review.body.data.canConfirm, true);
	const send = (code: number) => http.call('POST', activity + '/versions', code, { data: { confirmed: true }, etag: review.etag });
	await db.pool.query(`UPDATE "User" SET is_active=false WHERE user_id='f7-manager'`);
	assert.equal((await send(403)).body.code, 'ACCOUNT_DISABLED');
	await db.pool.query(`UPDATE "User" SET is_active=true WHERE user_id='f7-manager';
		DELETE FROM "UserPermission" WHERE user_id='f7-manager' AND permission_id=50`);
	assert.equal((await send(403)).body.code, 'FORBIDDEN');
	await assert.rejects(verification.confirm('f7-manager', 'F7-ACT', review.etag, true), { code: 'FORBIDDEN' });
	await db.pool.query(`INSERT INTO "UserPermission" (user_id,permission_id) VALUES ('f7-manager',50);
		DELETE FROM "RoleAllowedPermission" WHERE role_id=41 AND permission_code='attendance.record'`);
	assert.equal((await send(403)).body.code, 'FORBIDDEN');
	await assert.rejects(verification.confirm('f7-manager', 'F7-ACT', review.etag, true), { code: 'FORBIDDEN' });
	await db.pool.query(`INSERT INTO "RoleAllowedPermission" (role_id,permission_code) VALUES (41,'attendance.record');
		DELETE FROM "ActivityManage" WHERE activity_id='F7-ACT' AND user_id='f7-manager'`);
	await send(404);
	await db.pool.query(`INSERT INTO "ActivityManage" VALUES ('F7-ACT','f7-manager')`);
	const retired = await http.call('POST', '/manager/activities/F7-ACT/sessions/1/attendance/previews', 409, { data: {} });
	assert.equal(retired.body.code, 'INVALID_STATE');
	assert.equal((await db.pool.query(`SELECT FROM "ParticipationListVersion"`)).rowCount, 0);
	const notice = new ParticipationNoticeService(runtime.pool, async () => ({ userId: 'f7-manager', language: 'en' }));
	assert.equal((await notice.evaluate('F7-ACT')).state, 'queued');
	assert.equal((await notice.evaluate('F7-ACT')).state, 'already_queued');
	assert.equal((await send(200)).body.data.summary.version, 1);
	assert.equal((await send(200)).body.data.summary.version, 1);
	assert.equal((await notice.evaluate('F7-ACT')).state, 'confirmed');
	assert.equal((await db.pool.query(`SELECT FROM "NotificationDelivery" WHERE status='pending'`)).rowCount, 1);
	await http.call('GET', activity + '/versions/1', 200);
	await http.call('GET', activity + '/versions/1', 404, { actor: 'f7-other' });
	await http.call('GET', activity + '/history', 200);
	await http.call('GET', activity + '/history', 404, { actor: 'f7-other' });
	await http.call('GET', activity + '/export', 403, { actor: 'f7-s1' });
	await http.call('GET', activity + '/export', 404, { actor: 'f7-other' });
	assert.equal((await http.pdf(activity + '/export?language=en')).headers.get('Content-Language'), 'en');
	for (const statement of [
		`UPDATE "ParticipationListVersion" SET confirmed_by_name='different'`,
		`DELETE FROM "ParticipationConfirmationReplay"`, `DELETE FROM "ActivityScoreAwardClaim"`,
		`UPDATE "TrainingScore" SET points_awarded=99`, `UPDATE "VerificationNotice" SET kind='reminder'`,
		`DELETE FROM "AuditLog"`, `UPDATE schema_migrations SET applied_at=now()`,
	]) await assert.rejects(runtime.pool.query(statement), { code: '42501' });
	await assert.rejects(db.pool.query(`DELETE FROM "TrainingScore"`), { code: '23503' });
	await assert.rejects(db.pool.query(`DELETE FROM "Registration" WHERE registration_id=1`), { code: '23503' });
});
