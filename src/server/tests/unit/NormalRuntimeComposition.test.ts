import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.ts';
import config from '../../src/config/config.ts';
import DbConnection from '../../src/connections/db.ts';
import { verifyRestrictedRuntime } from '../../src/connections/phaseC.ts';
import { startRequestEvidenceCleanup } from '../../src/jobs/requestEvidenceCleanup.ts';

const restricted = { role:'app_runtime', sessionRole:'app_runtime' };
const cases = [
	{ name:'direct login', user:'app_runtime', identity:restricted, allowed:true },
	{ name:'session pooler login', user:'app_runtime.fixture', identity:restricted, allowed:true },
	{ name:'direct login configured with unverified authority', user:'app_runtime', identity:undefined, allowed:false },
	{ name:'pooler suffix with an unrelated database role', user:'app_runtime.fixture',
		identity:{ role:'ai_gateway', sessionRole:'ai_gateway' }, allowed:false },
	{ name:'effective role reached with SET ROLE', user:'app_runtime.fixture',
		identity:{ role:'app_runtime', sessionRole:'postgres' }, allowed:false },
	{ name:'database unavailable', user:'app_runtime', identity:undefined, unavailable:true, allowed:false },
];

for (const { name, user, identity, unavailable, allowed } of cases) {
	test(`conditional runtime routes with ${name}`, async t => {
		const previousUser = config.db.dbUser;
		config.db.dbUser = user;
		t.after(() => { config.db.dbUser = previousUser; });
		if (unavailable) t.mock.method(console,'error',() => {});
		const query = t.mock.method(DbConnection.pool,'query',async (statement: string) => {
			assert.match(statement,/current_user AS role, session_user AS "sessionRole"/);
			if (unavailable) throw new Error('database connection failed');
			return { rows:identity ? [identity] : [] };
		});
		const verifiedRestrictedRuntime = await verifyRestrictedRuntime();
		assert.equal(verifiedRestrictedRuntime,allowed);
		const server = createApp({ quiet:true,verifiedRestrictedRuntime }).listen(0,'127.0.0.1');
		t.after(() => new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve())));
		await once(server,'listening');
		const address = server.address();
		assert.ok(address && typeof address === 'object');
		const base = `http://127.0.0.1:${address.port}/api/v1/manager`;
		const versions = base+'/attendance-result/activities/fixture/versions';
		const confirm = await fetch(versions,{ method:'POST' });
		assert.equal(confirm.status,allowed ? 401 : 405);
		if (!allowed) assert.equal(confirm.headers.get('allow'),'GET');
		assert.equal((await fetch(versions)).status,401);
		const publication = await fetch(base+'/activities/fixture/training-policy',{ method:'POST' });
		assert.equal(publication.status,allowed ? 401 : 404);
		assert.equal(query.mock.callCount(),1);
	});
}

test('normal runtime rejects standalone scoring publication after checking Manager permission', async t => {
	const previousSecret = config.jwt.secret;
	config.jwt.secret = 'fixture-standalone-publication';
	t.after(() => { config.jwt.secret = previousSecret; });
	t.mock.method(DbConnection.pool,'query',async (statement: string, values: unknown[]) => {
		if (statement.includes('must_change_password')) {
			assert.deepEqual(values,['fixture-manager']);
			return { rows:[{ is_active:true,must_change_password:false }] };
		}
		assert.match(statement,/FROM "UserRole"/);
		assert.deepEqual(values,['fixture-manager','activity.manage']);
		return { rows:[{ allowed:1 }] };
	});
	t.mock.method(DbConnection.pool,'connect',async () => assert.fail('Standalone publication touched a write transaction'));
	const server = createApp({ quiet:true,verifiedRestrictedRuntime:true }).listen(0,'127.0.0.1');
	t.after(() => new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve())));
	await once(server,'listening');
	const address = server.address();
	assert.ok(address && typeof address === 'object');
	const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/manager/activities/fixture/training-policy`,{
		method:'POST',headers:{ 'Content-Type':'application/json',
			Authorization:`Bearer ${jwt.sign({ sub:'fixture-manager' },config.jwt.secret)}` },
		body:JSON.stringify({ mode:'participation_only' }),
	});
	assert.equal(response.status,409);
	assert.equal((await response.json()).code,'INVALID_STATE');
});

for (const available of [true,false,undefined,'unavailable'] as const) {
	test(`evidence cleanup with routine capability ${available}`, async t => {
		if (available === 'unavailable') t.mock.method(console,'error',() => {});
		const query = t.mock.method(DbConnection.pool,'query',async (statement: string) => {
			if (statement.includes('has_function_privilege')) {
				assert.match(statement,/phase_c_clean_expired_evidence\(integer\)/);
				if (available === 'unavailable') throw new Error('database connection failed');
				return { rows:available === undefined ? [] : [{ available }] };
			}
			assert.equal(statement,'SELECT public.phase_c_clean_expired_evidence(100)');
			return { rows:[{ n:1 }] };
		});
		const stop = startRequestEvidenceCleanup(DbConnection.pool);
		t.after(stop);
		await setImmediate();
		assert.equal(query.mock.callCount(),available === true ? 2 : 1);
	});
}
