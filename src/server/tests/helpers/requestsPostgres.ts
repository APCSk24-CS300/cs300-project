import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { applyActivityAwardMigration, applyConfirmationReplayMigration, applyNotificationManagementMigrations,
	applyVerificationNoticeMigration, disposableFunction7Database } from './function7Postgres.ts';
import { PDF } from './fileBytes.ts';
import { RequestAssignmentService, type RoutingSnapshot } from '../../src/services/RequestAssignmentService.ts';
import { RequestEvidenceService } from '../../src/services/RequestEvidenceService.ts';
import { RequestWorkflowService } from '../../src/services/RequestWorkflowService.ts';

export const requestsDatabaseUrl = process.env.REQUESTS_TEST_DATABASE_URL;
const numbered = (name: string) => readFile(new URL(`../../../db/migrations/${name}.sql`, import.meta.url), 'utf8');
export const applyRequestsMigration = async (pool: Pool) => pool.query(await numbered('023_function10_requests'));
export const applyActivityAppealCompatibility = async (pool: Pool) => pool.query(await numbered('024_function7_internal_appeal_rule_link'));
export const applyRecognitionEntitlementMigration = async (pool: Pool) => pool.query(await numbered('025_function7_recognition_entitlement'));

export async function requestsFixture() {
	const url = new URL(requestsDatabaseUrl!);
	if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/function7_test_requests') {
		throw new Error('Set REQUESTS_TEST_DATABASE_URL to a dedicated loopback function7_test_requests database');
	}
	// The numbered policy migrations reference public explicitly.
	const admin = new Pool({ connectionString: url.toString() });
	const name = 'function7_test_requests_' + randomUUID().replaceAll('-', '').slice(0, 16);
	let db: Awaited<ReturnType<typeof disposableFunction7Database>> | undefined;
	let created = false;
	const close = async () => {
		try {
			await db?.close();
			if (created) await admin.query(`DROP DATABASE ${name}`);
		} finally { await admin.end(); }
	};
	try {
		await admin.query(`CREATE DATABASE ${name}`);
		created = true;
		url.pathname = '/' + name;
		db = await disposableFunction7Database(url.toString(), true, true, true);
		await applyActivityAwardMigration(db.pool);
		await applyConfirmationReplayMigration(db.pool);
		await applyNotificationManagementMigrations(db.pool);
		await applyVerificationNoticeMigration(db.pool);
		for (const migration of ['019_function7_training_policy','020_function7_semester_training_policy',
			'021_function7_training_evidence','022_function7_activity_policy_binding']) {
			await db.pool.query(await numbered(migration));
		}
		await db.pool.query(`
			INSERT INTO "Permission"(permission_id,code,description)
			VALUES (9901,'appeal.submit','Submit fixture requests'),(9902,'appeal.review','Review fixture requests')
			ON CONFLICT (code) DO NOTHING;
			INSERT INTO "RoleAllowedPermission"(role_id,permission_code)
			SELECT role_id,CASE WHEN code='student' THEN 'appeal.submit' ELSE 'appeal.review' END
			FROM "Role" WHERE code IN ('student','manager') ON CONFLICT DO NOTHING;
			INSERT INTO "UserPermission"(user_id,permission_id)
			SELECT u.user_id,p.permission_id FROM "User" u CROSS JOIN "Permission" p
			WHERE (u.user_id IN ('f7-s1','f7-s2','f7-s3') AND p.code='appeal.submit')
			   OR (u.user_id IN ('f7-manager','f7-other') AND p.code='appeal.review')
			ON CONFLICT DO NOTHING`);
		return { pool: db.pool, close, databaseUrl: url.toString() };
	} catch (error) {
		await close();
		throw error;
	}
}

export function requestsServices(pool: Pool) {
	let routing: RoutingSnapshot | null = { scope: { kind: 'faculty', id: 'F7' }, managerIds: [] };
	const denied = new Set<string>();
	const assignments = new RequestAssignmentService(pool, async () => routing, { pollSeconds: 30, maxBackoffSeconds: 300 });
	const evidence = new RequestEvidenceService(pool, 600);
	const workflow = new RequestWorkflowService(pool, {
		authorizeFiling: async () => {},
		authorizeEdit: async () => {},
		reviewScope: async (_db, actor) => denied.has(actor) ? 'denied' : 'allowed',
		prepareReview: async (_db, head) => ({ requestId: head.id }),
		routeInitial: (db, head) => assignments.routeInitial(db, head),
	});
	const upload = { fileName: 'support.pdf', declaredMime: 'application/pdf', bytes: PDF() };
	const stage = (draftKey: string, actor = 'f7-s1') => evidence.stage(actor, { operation: 'create', draftKey }, 'upload', upload);
	const filing = (draftKey: string, handle: string) => ({ draftKey, contextToken: 'fixture-verified', semesterId: 1,
		subject: { kind: 'external_recognition' as const, category: 'fixture-category', subject: 'Fixture subject' },
		description: 'Fixture description', handles: [handle] });
	const file = async (draftKey: string, actor = 'f7-s1') => {
		const staged = await stage(draftKey, actor);
		return workflow.file(actor, 'file', filing(draftKey, staged.original.handle));
	};
	return { evidence, workflow, assignments, stage, file, filing, upload, denied,
		setRouting: (value: RoutingSnapshot | null) => { routing = value; } };
}
