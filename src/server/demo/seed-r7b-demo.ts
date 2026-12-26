import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { withTransaction } from '../src/repositories/AdminAudit.ts';
import { readBoundDeclarativeTrainingPolicy } from '../src/repositories/TrainingPolicyRepository.ts';
import { compileTrainingPolicy } from '../src/services/TrainingPolicyCompiler.ts';
import { FacultyAuthorityPublisher } from '../src/services/FacultyAuthorityPublisher.ts';
import { verifyRecognitionContexts } from '../tests/integration/r7bRecognitionContext.test.ts';
import { activityManager, admin, faculty, requestManager, seedFixture, student } from './r7b-fixture.ts';
import { runSmoke } from './r7b-smoke.ts';
import { verifyElapsedFeedback } from './r7b-elapsed.ts';

const policyKey = 'hcmus-1028-2020-handbook-d4-school-wide';
const digest = '63d786887531b6a407b7b45d5cc2fe5afc6a3198ffc55d2e3564bae23f4ed39a';

async function main() {
	const port = Number(process.env.R7B_LOCAL_PORT);
	const profile = process.env.R7B_PROFILE;
	const clusterId = process.env.R7B_CLUSTER_ID ?? '';
	assert.ok([15434, 15435].includes(port) && /^\d+$/.test(clusterId), 'Run through run-r7b-local.ps1');
	assert.ok(profile === 'Elapsed' || profile === 'Manual' || profile === 'Feedback');
	assert.ok(process.env.POSTGRES_PASSWORD && process.env.F7_F10_RUNTIME_PASSWORD, 'Missing disposable credentials');

	const input = readFileSync(new URL('../../db/datasets/handbook-policy-d4-school-wide.json', import.meta.url));
	const policy = compileTrainingPolicy(input);
	assert.ok(policy.status === 'valid' && policy.policyKey === policyKey && policy.digest === digest,
		'Unexpected D4 package identity');
	console.log(`D4=${policy.policyKey} digest=${policy.digest}`);

	const connection = {
		host: '127.0.0.1', port, database: 'myHCMUS', ssl: false, connectionTimeoutMillis: 5000,
	};
	const owner = new Pool({ ...connection, user: 'postgres', password: process.env.POSTGRES_PASSWORD });
	const runtime = new Pool({ ...connection, user: 'app_runtime', password: process.env.F7_F10_RUNTIME_PASSWORD });
	try {
		const { rows: [target] } = await owner.query<{
			cluster: string; ledger: string; origin: string; started: string; policy_exists: boolean;
		}>(`
			SELECT system_identifier::text AS cluster, version || ':' ||
				(SELECT count(*) FROM schema_migrations) AS ledger, origin,
				pg_postmaster_start_time()::text AS started,
				EXISTS (SELECT FROM "TrainingPolicy" WHERE policy_key = $1) AS policy_exists
			FROM pg_control_system() CROSS JOIN numbered_migration_plans
			WHERE version = 'd3.2-v28' AND completed_at IS NOT NULL`, [policyKey]);
		assert.ok(target?.cluster === clusterId && target.ledger === 'd3.2-v28:81' && target.origin === 'fresh',
			'Unexpected database identity or v28 ledger');
		assert.ok(!target.policy_exists, 'Refusing a database with an existing D4 catalogue');
		console.log(`LEDGER=${target.ledger} origin=${target.origin} cluster=${target.cluster}`);
		const fixture = await withTransaction(owner, async db => {
			const { rows: [session] } = await db.query('SELECT system_identifier::text AS cluster FROM pg_control_system()');
			assert.equal(session.cluster, clusterId);
			return seedFixture(db, policy, profile === 'Elapsed', profile === 'Manual');
		});
		console.log(`PUBLISHED D4 once and sealed terms ${fixture.policies.map(term => term.id).join(',')} current academic year ${fixture.academicYear}`);

		const { rows: [login] } = await runtime.query<{
			role: string; login: string; db: string; started: string; publisher: boolean;
		}>(`
			SELECT current_user AS role, session_user AS login, current_database() AS db,
				pg_postmaster_start_time()::text AS started,
				pg_has_role(current_user,'training_policy_publisher','MEMBER') AS publisher`);
		assert.ok(login.role === 'app_runtime' && login.login === 'app_runtime' && login.db === 'myHCMUS' &&
			login.started === target.started && !login.publisher, 'Expected an independent, restricted runtime login');
		console.log('RUNTIME current_user=app_runtime session_user=app_runtime publisher_member=false');

		await assert.rejects(withTransaction(runtime, db => db.query(`
			INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason)
			VALUES ('SEED-ADMIN','TrainingPolicy','r7b-denied','training_policy.catalogue_publish_v1','Synthetic denial check')`)),
		{ code: '42501' });
		assert.equal((await owner.query(`SELECT FROM "AuditLog" WHERE entity_id='r7b-denied'`)).rowCount, 0);
		console.log('B08 protected publication denied (42501), no audit row');
		for (const term of fixture.policies) {
			const bound = await readBoundDeclarativeTrainingPolicy(runtime, term.id, term.populationRef);
			assert.equal(bound.kind, 'resolved', `Protected consumption of term ${term.id}: ${JSON.stringify(bound)}`);
			assert.equal(bound.compiled.digest, digest);
			assert.deepEqual(bound.binding.db03Projections, term.projections);
		}
		console.log('RUNTIME verified three protected bindings with exact DB03 projection receipts');
		const publisher = new FacultyAuthorityPublisher(owner, { managerAssignments: new Set([admin]), academicFacts: new Set([admin]) }, fixture.office);
		await publisher.managerAssignment({ actor: admin, source: 'r7b-disposable', reason: 'Synthetic R7B grant scope',
			manager: requestManager, faculty, revoke: false, expectedRevision: 0 });
		if (profile === 'Elapsed') {
			await verifyRecognitionContexts(owner, runtime, { student, office: fixture.office, category: fixture.category,
				semester: fixture.policies[2].id, secondSemester: fixture.policies[0].id, policyKey });
			await verifyElapsedFeedback(owner, runtime, fixture);
		} else if (profile === 'Manual') {
			const password = process.env.R7B_BROWSER_PASSWORD;
			assert.ok(password && /^[a-f0-9]{32}$/.test(password));
			const { default: bcrypt } = await import('bcrypt');
			const hash = await bcrypt.hash(password, 10);
			const logins = await owner.query<{ email: string; user_id: string }>(`
				UPDATE "User" SET password_hash=$1,must_change_password=false,is_active=true
				WHERE user_id=ANY($2) RETURNING email,user_id`, [hash, [student, activityManager, requestManager]]);
			assert.equal(logins.rowCount, 3);
			await runSmoke(owner, runtime, fixture, true);
			const { verifyManualBackend } = await import('./r7b-backend.ts');
			await verifyManualBackend({ port, office: fixture.office, started: target.started,
				password: process.env.F7_F10_RUNTIME_PASSWORD, aiPassword: process.env.F7_F10_AI_PASSWORD!,
				scopeKey: process.env.D3_SCORING_SCOPE_KEY!, jwtSecret: process.env.R7B_BACKEND_SECRET! }, logins.rows, password);
		} else {
			await runSmoke(owner, runtime, fixture);
		}
	} finally {
		await Promise.allSettled([runtime.end(), owner.end()]);
	}
}

main().catch(error => {
	console.error('R7B failed:', { message: error.message, code: error.code, constraint: error.constraint, stack: error.stack });
	process.exitCode = 1;
});
