import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'admin-access-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createRequireAdminAccess, createRequireAccess } = await import('../../src/middleware/RequireAdminAccess.ts');
const { FakeAdminAccessStore } = await import('../helpers/adminFakes.ts');
const { captureErrors } = await import('../helpers/fakes.ts');

const token = (sub: string) => jwt.sign({ sub }, 'admin-access-test-secret');

function store() {
	return new FakeAdminAccessStore({
		admin: { roles: ['administrator'], permissions: ['users.manage'] },
		student: { roles: ['student'], permissions: [] },
		disabled: { roles: ['administrator'], permissions: ['users.manage'], isActive: false },
		fresh: { roles: ['administrator'], permissions: ['users.manage'], mustChangePassword: true }
	});
}

/** Runs a handler chain against a minimal request and reports the response, or that the chain reached its end. */
async function run(handlers: any[], req: { method?: string, headers?: Record<string, string> }) {
	const out: { status?: number, body?: any, headers: Record<string, string>, reached: boolean } = { headers: {}, reached: false };
	const res: any = { locals: {} };
	res.status = (s: number) => { out.status = s; return res; };
	res.set = (k: string, v: string) => { out.headers[k] = v; return res; };
	res.json = (b: unknown) => { out.body = b; return res; };
	for (const h of handlers) {
		let nextCalled = false;
		await h({ method: 'GET', headers: {}, ...req }, res, () => { nextCalled = true; });
		if (!nextCalled) return out;
	}
	out.reached = true;
	return out;
}

const bearer = (sub: string) => ({ authorization: `Bearer ${token(sub)}` });

test('method guard returns 405 with Allow in the contract shape', async () => {
	const access = createRequireAdminAccess(store());
	const r = await run([access.method(['GET'])], { method: 'DELETE' });
	assert.equal(r.status, 405);
	assert.equal(r.headers['Allow'], 'GET');
	assert.equal(r.body.code, 'METHOD_NOT_ALLOWED');
	assert.equal(r.body.success, false);
});

test('no token, wrong scheme and bad token are 401 UNAUTHENTICATED', async () => {
	const access = createRequireAdminAccess(store());
	for (const headers of [{}, { authorization: 'Basic abc' }, { authorization: 'Bearer not-a-jwt' }]) {
		const r = await run(access.permission('users.manage'), { headers });
		assert.equal(r.status, 401, JSON.stringify(headers));
		assert.equal(r.body.code, 'UNAUTHENTICATED');
		assert.equal(r.headers['WWW-Authenticate'], 'Bearer realm="api"');
	}
});

test('a valid token for an unknown account is 401', async () => {
	const r = await run(createRequireAdminAccess(store()).permission('users.manage'), { headers: bearer('ghost') });
	assert.equal(r.status, 401);
});

test('disabled account is 403 ACCOUNT_DISABLED, password change pending is 403 PASSWORD_CHANGE_REQUIRED', async () => {
	const access = createRequireAdminAccess(store());
	assert.equal((await run(access.permission('users.manage'), { headers: bearer('disabled') })).body.code, 'ACCOUNT_DISABLED');
	assert.equal((await run(access.permission('users.manage'), { headers: bearer('fresh') })).body.code, 'PASSWORD_CHANGE_REQUIRED');
});

test('missing permission is 403 FORBIDDEN; the permission holder passes', async () => {
	const access = createRequireAdminAccess(store());
	const denied = await run(access.permission('users.manage'), { headers: bearer('student') });
	assert.equal(denied.status, 403);
	assert.equal(denied.body.code, 'FORBIDDEN');
	const allowed = await run(access.permission('users.manage'), { headers: bearer('admin') });
	assert.equal(allowed.reached, true);
});

test('a permission removed between two requests is refused on the second', async () => {
	const s = store();
	const access = createRequireAdminAccess(s);
	assert.equal((await run(access.permission('users.manage'), { headers: bearer('admin') })).reached, true);
	s.accounts.admin.permissions = [];
	const second = await run(access.permission('users.manage'), { headers: bearer('admin') });
	assert.equal(second.status, 403);
});

test('an account disabled between two requests is refused on the second', async () => {
	const s = store();
	const access = createRequireAdminAccess(s);
	assert.equal((await run(access.permission('users.manage'), { headers: bearer('admin') })).reached, true);
	s.accounts.admin.isActive = false;
	assert.equal((await run(access.permission('users.manage'), { headers: bearer('admin') })).body.code, 'ACCOUNT_DISABLED');
});

test('a lookup failure is 503 and is logged without the token', async () => {
	const s = store();
	s.fail = true;
	const { result, logs } = await captureErrors(() => run(createRequireAdminAccess(s).permission('users.manage'), { headers: bearer('admin') }));
	assert.equal(result.status, 503);
	assert.equal(result.body.code, 'SERVICE_UNAVAILABLE');
	assert.ok(logs.join(' ').includes('access_lookup_failed'));
	assert.ok(!logs.join(' ').includes(token('admin')));
});

test('manager routes use the same chain under createRequireAccess: a manager token passes activity.manage and is refused users.manage', async () => {
	const access = createRequireAccess(new FakeAdminAccessStore({ manager: { roles: ['manager'], permissions: ['activity.manage'] } }));
	assert.equal(createRequireAccess, createRequireAdminAccess);
	const allowed = await run(access.permission('activity.manage'), { headers: bearer('manager') });
	assert.equal(allowed.reached, true);
	const refused = await run(access.permission('users.manage'), { headers: bearer('manager') });
	assert.equal(refused.status, 403);
	assert.equal(refused.body.code, 'FORBIDDEN');
});
