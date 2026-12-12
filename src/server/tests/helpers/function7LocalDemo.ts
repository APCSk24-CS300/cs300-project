import bcrypt from 'bcrypt';
import express from 'express';
import { databaseUrl, disposableFunction7Database } from './function7Postgres.ts';
import { seedFunction7History } from './function7HistoryFixtures.ts';

if (!databaseUrl || process.env.NODE_ENV === 'production') {
	throw new Error('Set FUNCTION7_TEST_DATABASE_URL to an isolated loopback test database');
}

const db = await disposableFunction7Database(databaseUrl);
const url = new URL(databaseUrl);
process.env.DB_HOST = url.hostname.replace(/^\[|\]$/g, '');
process.env.DB_PORT = url.port || '5432';
process.env.DB_NAME = url.pathname.slice(1);
process.env.DB_USER = decodeURIComponent(url.username);
process.env.DB_PASSWORD = decodeURIComponent(url.password);
process.env.DB_SSL = 'false';
process.env.PGOPTIONS = `-c search_path=${db.schema},public`;
process.env.JWT_SECRET = 'function7-disposable-demo';


const fixturePassword = await bcrypt.hash('function7-demo', 10);
await db.pool.query(`
	INSERT INTO "Role" (role_id,code,name) VALUES (43,'administrator','Audit fixture');
	INSERT INTO "RoleAllowedPermission" (role_id,permission_code) VALUES (43,'audit.read');
	INSERT INTO "RolePermission" (role_id,permission_id)
		SELECT 43, permission_id FROM "Permission" WHERE code = 'audit.read';
`);
await db.pool.query(`
	INSERT INTO "User" (user_id,email,password_hash,full_name)
		VALUES ('f7-auditor','f7-auditor@example.invalid',$1,'Attendance auditor');
`, [fixturePassword]);
await db.pool.query(`
	INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id) VALUES ('f7-auditor',43,'f7-manager');
	INSERT INTO "Administrator" (user_id) VALUES ('f7-auditor');
`);
await db.pool.query('UPDATE "User" SET password_hash = $1', [fixturePassword]);
await db.pool.query(`INSERT INTO "Attendance" (activity_id, schedule_id, registration_id,status,recorded_by_user_id)
	VALUES ('F7-ACT',1,1,'attended','f7-manager')`);
const c2bFixture = process.env.FUNCTION7_C2B_FIXTURE === '1';
if (!c2bFixture) {
	const { ManagerActivityRepository } = await import('../../src/repositories/ManagerActivityRepository.ts');
	await new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager');
	await seedFunction7History(db.pool, new Date(Date.now() - 24 * 3600000));
}

const importFixture = process.env.FUNCTION7_B3_FIXTURE === '1';
if (importFixture) {
	await db.pool.query(`INSERT INTO "User" (user_id,email,password_hash,full_name)
		VALUES ('00127001','f7-template@example.invalid',$1,'Template student')`, [fixturePassword]);
	await db.pool.query(`
		INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('00127001','F7',2024);
		INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id) VALUES ('00127001',42,'f7-manager');
		WITH created AS (
			INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,confirmed_at)
				VALUES ('F7-ACT','00127001',1,'confirmed',now()) RETURNING registration_id
		)
		INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id)
			SELECT 'F7-ACT',registration_id,1 FROM created;
	`);
}
if (!c2bFixture && (importFixture || process.env.FUNCTION7_B2_FIXTURE === '1')) {
	await db.pool.query(`
		INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (1,'f7-manager');
		INSERT INTO "ScoreCriterion" (code,name) VALUES ('F7','Fixture historical practice');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
			VALUES (1,1,now(),1,0,20,100);
		INSERT INTO "TrainingScore" (participation_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
			VALUES (1,1,1,1,3,3,3,'f7-manager');
	`);
	console.log(`${importFixture ? 'B3' : 'B2'} disposable schema: ${db.schema}`);
}

const { createApp } = await import('../../src/app.ts');
const { default: connection } = await import('../../src/connections/db.ts');
const regularApp = createApp({ llmClient: { generate: async () => ({ text: '' }) } as never });
const demo = c2bFixture ? express() : regularApp;
if (c2bFixture) {
	const { seedConfirmationFixture, historicalPolicy, laterPolicy } = await import('./function7C2bFixture.ts');
	const { mountFunction7Http } = await import('./function7Http.ts');
	const { ParticipationVerificationService } = await import('../../src/services/ParticipationVerificationService.ts');
	await seedConfirmationFixture(db.pool);
	mountFunction7Http(demo, db.pool, undefined, undefined,
		new ParticipationVerificationService(db.pool, async () => [historicalPolicy, laterPolicy]));
	demo.use(regularApp);
	console.log(`C2b disposable schema: ${db.schema}`);
}
const port = Number(process.env.FUNCTION7_DEMO_PORT ?? 8080);
const server = demo.listen(port, '127.0.0.1', () => {
	console.log(`Function 7 demo listening at http://127.0.0.1:${port}`);
	console.log('Sign in as f7-manager@example.invalid with the Function 7 fixture password.');
	console.log('UC-23 fixtures: f7-s1@example.invalid and f7-s2@example.invalid.');
});
const stop = () => server.close(async () => {
	await connection.pool.end();
	await db.close();
});
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
