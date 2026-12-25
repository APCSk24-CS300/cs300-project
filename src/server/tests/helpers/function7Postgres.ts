import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';

export const databaseUrl = process.env.FUNCTION7_TEST_DATABASE_URL;
const dbFile = (path: string) => readFile(new URL(`../../../db/${path}`, import.meta.url), 'utf8');

export async function applyAttendanceListMigration(pool: Pool) {
	await pool.query(await dbFile('migrations/012_function7_attendance_lists.sql'));
}

export async function applyParticipationVersionMigration(pool: Pool) {
	await pool.query(await dbFile('migrations/013_function7_participation_versions.sql'));
}

export async function applyActivityAwardMigration(pool: Pool) {
	await pool.query(await dbFile('migrations/014_function7_activity_award_claims.sql'));
}

export async function applyConfirmationReplayMigration(pool: Pool) {
	await pool.query(await dbFile('migrations/015_function7_participation_replays.sql'));
}

export async function applyNotificationManagementMigrations(pool: Pool) {
	await pool.query(await dbFile('migrations/008_notification_management.sql'));
	await pool.query(await dbFile('migrations/009_notification_attempt_timestamp.sql'));
}

export async function applyVerificationNoticeMigration(pool: Pool) {
	await pool.query(await dbFile('migrations/016_function7_verification_notices.sql'));
}

export async function disposableFunction7Database(url: string, applyListMigration = true, applyVersionMigration = true, isolatedDatabase = false) {
	const target = new URL(url);
	if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || !/^\/function7_test(?:_[a-z0-9_]+)?$/.test(target.pathname)) {
		throw new Error('Function 7 requires an explicitly disposable loopback function7_test database');
	}
	const schema = isolatedDatabase ? 'public' : `f7_${randomUUID().replaceAll('-', '')}`;
	const admin = new Pool({ connectionString: url });
	const pool = new Pool({ connectionString: url, options: `-c search_path=${schema},public` });
	if (!isolatedDatabase) await admin.query(`CREATE SCHEMA ${schema}`);
	async function close() {
		await pool.end();
		try { if (!isolatedDatabase) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
		finally { await admin.end(); }
	}
	try {
		const base = await dbFile('schema.sql');
		// The base file has no numbered includes. Fixtures explicitly choose the
		// migrations required by their scenario, independently of Docker init.
		await pool.query(base.slice(base.indexOf('CREATE TABLE "Role"')));
		await pool.query(await dbFile('registration_schema.sql'));
		for (const migration of [
			'001_schema_migrations', '002_system_admin', '003_activity_management', '004_activity_organization_hierarchy',
			'005_activity_organization_parents', '006_activity_rich_content', '007_activity_attachments',
		]) await pool.query(await dbFile(`migrations/${migration}.sql`));
		await pool.query(`
			INSERT INTO "Role" (role_id,code,name) VALUES (41,'manager','Manager'),(42,'student','Student');
			INSERT INTO "Permission" (permission_id,code,description) VALUES (50,'attendance.record','Record'),(51,'activity.manage','Activity management'),
				(52,'activity.discovery.read','Discover published activities'),(53,'score.submit','Submit training scores');
			INSERT INTO "RolePermission" (role_id,permission_id) VALUES (41,50),(41,51),(41,53);
			INSERT INTO "User" (user_id,email,password_hash,full_name) VALUES
				('f7-manager','f7-manager@example.invalid','test-hash','Scoped manager'),
				('f7-other','f7-other@example.invalid','test-hash','Unassigned manager'),
				('f7-s1','f7-s1@example.invalid','test-hash','Student One'),
				('f7-s2','f7-s2@example.invalid','test-hash','Student Two'),
				('f7-s3','f7-s3@example.invalid','test-hash','Cancelled Student');
			INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id)
				SELECT user_id, CASE WHEN user_id IN ('f7-manager','f7-other') THEN 41 ELSE 42 END, 'f7-manager' FROM "User";
			INSERT INTO "Manager" (user_id) VALUES ('f7-manager'),('f7-other');
			INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('F7','F7','Function 7');
			INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('f7-s1','F7',2024),('f7-s2','F7',2024),('f7-s3','F7',2024);
			INSERT INTO "Organization" (name,type) VALUES ('Function 7 demo','club');
			INSERT INTO "OrganizationMember" (organization_id,user_id,responsibility,starts_at,scope_level)
				VALUES (1,'f7-manager','Attendance',now()-interval '1 day','club'),(1,'f7-other','No activity assignment',now()-interval '1 day','club');
			INSERT INTO "ActivityCategory" (category_id,name) VALUES (1,'Participation');
			INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at) VALUES (1,'Q12627','2026-09-01','2026-12-31');
			INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,capacity,registration_opens_at,
				registration_closes_at,status,created_by_user_id,min_attended_sessions) VALUES
				('F7-ACT',1,'Attendance fixture',1,1,10,now()-interval '10 days',now()-interval '9 days','ongoing','f7-manager',1);
			INSERT INTO "ActivityManage" (activity_id,user_id) VALUES ('F7-ACT','f7-manager');
			INSERT INTO "ActivitySchedule" (activity_id, starts_at, ends_at, location) VALUES
				('F7-ACT',now()-interval '8 days',now()-interval '8 days'+interval '1 hour','Lab'),
				('F7-ACT',now()-interval '7 days',now()-interval '7 days'+interval '1 hour','Lab');
			INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,confirmed_at)
				VALUES ('F7-ACT','f7-s1',1,'confirmed',now()),('F7-ACT','f7-s2',1,'confirmed',now()),('F7-ACT','f7-s3',1,'cancelled',NULL);
			INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id)
				VALUES ('F7-ACT',1,1),('F7-ACT',2,1),('F7-ACT',2,2),('F7-ACT',3,1);
		`);
		for (const name of ['008_function7_legacy_permission_ceiling', '008_permission_model', '009_account_function7_access',
			'009_function7_previews', '010_function7_attendance', '011_function7_verification']) {
			await pool.query(await dbFile(`migrations/${name}.sql`));
		}
		// Replay with populated lookup, grant and roster rows.
		for (const name of ['009_account_function7_access', '009_function7_previews', '010_function7_attendance', '011_function7_verification']) {
			await pool.query(await dbFile(`migrations/${name}.sql`));
		}
		// Legacy attendance fixtures have no declared session obligations.
		await pool.query(`ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS is_mandatory boolean;
			ALTER TABLE "ScoringPolicyVersion" ADD COLUMN IF NOT EXISTS activated_at timestamptz`);
		if (applyListMigration) await applyAttendanceListMigration(pool);
		if (applyVersionMigration) await applyParticipationVersionMigration(pool);
		return { pool, schema, close };
	} catch (error) {
		await close();
		throw error;
	}
}

/** A per-test database for migrations which reference public explicitly. */
export async function disposableFunction7PublicDatabase(url: string, applyListMigration = true) {
	const target = new URL(url);
	if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || !/^\/function7_test(?:_[a-z0-9_]+)?$/.test(target.pathname)) {
		throw new Error('Function 7 requires an explicitly disposable loopback function7_test database');
	}
	const admin = new Pool({ connectionString: url });
	const name = `function7_test_${randomUUID().replaceAll('-', '')}`;
	let created = false;
	let db: Awaited<ReturnType<typeof disposableFunction7Database>> | undefined;
	const close = async () => {
		try {
			await db?.close();
			if (created) await admin.query(`DROP DATABASE ${name}`);
		} finally { await admin.end(); }
	};
	try {
		await admin.query(`CREATE DATABASE ${name}`);
		created = true;
		target.pathname = `/${name}`;
		db = await disposableFunction7Database(target.toString(), applyListMigration, true, true);
		return { ...db, close };
	} catch (error) {
		await close();
		throw error;
	}
}

/** Activity transitions also read reference locations, program eligibility and the shared policy catalogue.
 * Keep this opt-in: older and policy-specific fixtures select their own migrations.
 */
export async function disposableFunction7ActivityDatabase(url: string, applyListMigration = true) {
	const db = await disposableFunction7PublicDatabase(url, applyListMigration);
	try {
		// These migrations use a public schema. Leave reference rows and legacy
		// locations alone so the same fixture can exercise the attendance cutover.
		await db.pool.query(`DO $$ BEGIN
			IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime') THEN
				CREATE ROLE app_runtime NOLOGIN;
			END IF;
		END $$`);
		for (const migration of ['047_reference_programs_calendars', '048_reference_locations']) {
			await db.pool.query(await dbFile(`migrations/${migration}.sql`));
		}
		await db.pool.query(await dbFile('migrations/010_training_policy_sections.sql'));
		// Only the canonical knowledge table (and its vector type) is needed by
		// migration 012. ai_schema.sql is a psql bootstrap script, not a pg query.
		const aiSchema = (await dbFile('ai_schema.sql')).replaceAll('\r\n', '\n');
		const tables = [...aiSchema.matchAll(/^CREATE TABLE IF NOT EXISTS "AiKnowledgeChunk" \([^;]*?^[ \t]*\);[ \t]*$/gm)];
		if (tables.length !== 1 || /^[ \t]*\\/m.test(tables[0][0])) {
			throw new Error('Expected one standalone canonical AiKnowledgeChunk table DDL');
		}
		await db.pool.query('CREATE EXTENSION IF NOT EXISTS vector');
		await db.pool.query(tables[0][0]);
		await db.pool.query(await dbFile('migrations/012_ai_policy_knowledge.sql'));
		return db;
	} catch (error) {
		await db.close();
		throw error;
	}
}
