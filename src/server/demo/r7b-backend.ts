import assert from 'node:assert/strict';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';

type Target = { port: number; office: string; started: string; password: string; aiPassword: string; scopeKey: string; jwtSecret: string };

async function localApp(target: Target) {
	assert.ok([15434, 15435].includes(target.port) && /^\d+$/.test(target.office) && target.started);
	for (const value of [target.password, target.aiPassword, target.jwtSecret]) assert.match(value ?? '', /^[a-f0-9]{32}$/);
	assert.match(target.scopeKey ?? '', /^[a-f0-9]{64}$/);
	for (const name of Object.keys(process.env)) if (name.startsWith('GEMINI_')) delete process.env[name];
	Object.assign(process.env, {
		DOTENV_CONFIG_PATH: '.r7b-local-no-dotenv',
		DB_HOST: '127.0.0.1', DB_PORT: String(target.port), DB_NAME: 'myHCMUS', DB_USER: 'app_runtime',
		DB_PASSWORD: target.password, DB_SSL: 'false', AI_DB_HOST: '127.0.0.1', AI_DB_PORT: String(target.port),
		AI_DB_NAME: 'myHCMUS', AI_DB_USER: 'ai_gateway', AI_DB_PASSWORD: target.aiPassword, AI_DB_SSL: 'false',
		JWT_SECRET: target.jwtSecret, D3_SCORING_SCOPE_KEY: target.scopeKey, STUDENT_AFFAIRS_OFFICE_ID: target.office,
		PHASE_C_REQUESTS_ENABLED: 'true', PHASE_C_PUBLISHER_ENABLED: 'false', TRAINING_SCORE_ACTIVITY_CLOSURE_ENABLED: 'true',
		EXTERNAL_EMAIL_SERVICE_URL: '',
	});
	const { default: DbConnection } = await import('../src/connections/db.ts');
	const { closeAiPool } = await import('../src/connections/aiDb.ts');
	const close = async () => { await Promise.all([DbConnection.pool.end(), closeAiPool()]); };
	try {
		const { rows: [identity] } = await DbConnection.pool.query(`
			SELECT current_user AS role, session_user AS login, pg_postmaster_start_time()::text AS started`);
		assert.deepEqual(identity, { role: 'app_runtime', login: 'app_runtime', started: target.started });
		const { createApp } = await import('../src/app.ts');
		return { app: createApp({ verifiedRestrictedRuntime: true, quiet: true }), close };
	} catch (error) {
		await close();
		throw error;
	}
}

export async function verifyManualBackend(target: Target, logins: { email: string; user_id: string }[], password: string) {
	const { app, close } = await localApp(target);
	const server = app.listen(0, '127.0.0.1');
	try {
		await once(server, 'listening');
		const address = server.address();
		assert.ok(address && typeof address === 'object');
		const base = `http://127.0.0.1:${address.port}/api/v1`;
		for (const { email, user_id } of logins) {
			const response = await fetch(base + '/auth/login', {
				method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
			});
			assert.equal(response.status, 200, `Synthetic login failed for ${user_id}`);
			const { data: { token } } = await response.json() as { data: { token: string } };
			const headers = { Authorization: `Bearer ${token}` };
			const me = await fetch(base + '/auth/me', { headers });
			assert.equal(me.status, 200);
			const context = await me.json() as { data: { user: { role: string } } };
			assert.equal(context.data.user.role, user_id === 'SEED-STUDENT-3' ? 'student' : 'manager');
			if (context.data.user.role === 'student') {
				const selected = await fetch(base + '/training-scores/me/policy-summary?semesterId=847203&includeFinalAggregates=true', { headers });
				assert.equal(selected.status, 200);
				const { data } = await selected.json() as { data: { resultStage: string; total: number } };
				assert.deepEqual([data.resultStage, data.total], ['live', 3]);
				const current = await fetch(base + '/training-scores/me/current-policy-summary', { headers });
				assert.equal(current.status, 200, 'Student-specific current semester must resolve');
				const currentData = (await current.json()).data;
				assert.deepEqual([currentData.semesterId, currentData.resultStage, currentData.total], ['847203','live',3]);
				const references = await fetch(base + '/training-scores/me/semesters', { headers });
				assert.equal(references.status, 200);
				const ids = (await references.json()).data.items.map((item: {semesterId: string})=>item.semesterId);
				for (const id of ['847201','847202','847203']) assert.ok(ids.includes(id), `Missing reference ${id}`);
				console.log('PASS v28 current and historical semester references', JSON.stringify({current:currentData.semesterId,ids}));
			}
		}
		console.log('PASS manual API launch, 3 synthetic logins and authenticated selected-term score read');
	} finally {
		await new Promise<void>(resolve => server.close(() => resolve()));
		await close();
	}
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
	const target = {
		port: Number(process.env.R7B_WEB_PORT), office: process.env.R7B_WEB_OFFICE!,
		started: process.env.R7B_WEB_STARTED!, password: process.env.R7B_WEB_RUNTIME_PASSWORD!,
		aiPassword: process.env.R7B_WEB_AI_PASSWORD!, scopeKey: process.env.R7B_WEB_SCOPE_KEY!, jwtSecret: process.env.R7B_WEB_JWT_SECRET!,
	};
	const { app, close } = await localApp(target);
	const listener = app.listen(18086, '127.0.0.1');
	listener.once('listening', () => console.log('R7B API listening at http://127.0.0.1:18086/api/v1'));
	const shutdown = () => listener.close(() => void close());
	process.once('SIGINT', shutdown);
	process.once('SIGTERM', shutdown);
	listener.once('error', error => {
		console.error('R7B API failed to listen:', error.message);
		void close();
		process.exitCode = 1;
	});
}
