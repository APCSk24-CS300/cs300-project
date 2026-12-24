import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'admin-matrix-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAccountPermissionStore, FakeAdminRoleStore, FakeAdminAuditStore, FakeAdminImportStore } = await import('../helpers/adminWorld.ts');
const { FakeAdminConfigStore } = await import('../helpers/adminConfigFake.ts');
const { FakeAdminReportStore } = await import('../helpers/adminReportFake.ts');
const { FakeAdminLookupStore } = await import('../helpers/adminLookupFake.ts');
const { FakeAdminAiFlagStore, FakeAdminAiStore } = await import('../helpers/fakes.ts');

// T085: every administration route, in every state of the caller. Method is checked first (405), then the token (401), then
// the account and permission (403); only an enabled administrator gets past the guards.

let world: InstanceType<typeof FakeAdminWorld>;
let server: Server, base: string;
const realError = console.error;
const token = (sub: string) => jwt.sign({ sub }, 'admin-matrix-test-secret');

/** [method, mounted path template, concrete path]. */
const OPERATIONS: [string, string, string][] = [
	['GET', '/admin/users', '/admin/users'],
	['POST', '/admin/users', '/admin/users'],
	['GET', '/admin/users/:userId', '/admin/users/student1'],
	['PATCH', '/admin/users/:userId', '/admin/users/student1'],
	['PUT', '/admin/users/:userId/role', '/admin/users/student1/role'],
	['POST', '/admin/users/:userId/temporary-password', '/admin/users/student1/temporary-password'],
	['PATCH', '/admin/users/:userId/status', '/admin/users/student1/status'],
	['GET', '/admin/faculties', '/admin/faculties'],
	['GET', '/admin/roles', '/admin/roles'],
	['GET', '/admin/roles/:roleId/permissions', '/admin/roles/1/permissions'],
	['PUT', '/admin/roles/:roleId/permissions', '/admin/roles/1/permissions'],
	['GET', '/admin/permissions', '/admin/permissions'],
	['GET', '/admin/users/:userId/permissions', '/admin/users/student1/permissions'],
	['PUT', '/admin/users/:userId/permissions', '/admin/users/student1/permissions'],
	['GET', '/admin/roles/:roleId/default-application', '/admin/roles/1/default-application'],
	['POST', '/admin/roles/:roleId/default-application', '/admin/roles/1/default-application'],
	['GET', '/admin/audit-logs', '/admin/audit-logs'],
	['POST', '/admin/imports', '/admin/imports'],
	['GET', '/admin/imports/:importId', '/admin/imports/none'],
	['DELETE', '/admin/imports/:importId', '/admin/imports/none'],
	['POST', '/admin/imports/:importId/confirm', '/admin/imports/none/confirm'],
	['GET', '/admin/activity-categories', '/admin/activity-categories'],
	['POST', '/admin/activity-categories', '/admin/activity-categories'],
	['PATCH', '/admin/activity-categories/:categoryId', '/admin/activity-categories/1'],
	['DELETE', '/admin/activity-categories/:categoryId', '/admin/activity-categories/1'],
	['GET', '/admin/score-criteria', '/admin/score-criteria'],
	['POST', '/admin/score-criteria', '/admin/score-criteria'],
	['GET', '/admin/score-criteria/:criteriaId', '/admin/score-criteria/1'],
	['PATCH', '/admin/score-criteria/:criteriaId', '/admin/score-criteria/1'],
	['DELETE', '/admin/score-criteria/:criteriaId', '/admin/score-criteria/1'],
	['GET', '/admin/score-criteria/:criteriaId/policy-versions', '/admin/score-criteria/1/policy-versions'],
	['POST', '/admin/score-criteria/:criteriaId/policy-versions', '/admin/score-criteria/1/policy-versions'],
	['POST', '/admin/score-criteria/:criteriaId/policy-versions/:versionId/activate', '/admin/score-criteria/1/policy-versions/1/activate'],
	['POST', '/admin/score-criteria/:criteriaId/policy-versions/:versionId/preview', '/admin/score-criteria/1/policy-versions/1/preview'],
	['GET', '/admin/semesters', '/admin/semesters'],
	['GET', '/admin/organizations', '/admin/organizations'],
	['GET', '/admin/organizations/:organizationId/members', '/admin/organizations/1/members'],
	['POST', '/admin/organizations/:organizationId/members', '/admin/organizations/1/members'],
	['PATCH', '/admin/organizations/:organizationId/members/:membershipId', '/admin/organizations/1/members/1'],
	['GET', '/admin/reports/overview', '/admin/reports/overview'],
	['GET', '/admin/reports/activities', '/admin/reports/activities'],
	['GET', '/admin/reports/registrations', '/admin/reports/registrations'],
	['GET', '/admin/reports/training-scores', '/admin/reports/training-scores'],
	['GET', '/admin/ai/flags', '/admin/ai/flags'],
	['GET', '/admin/ai/flags/:flagId', '/admin/ai/flags/1'],
	['PATCH', '/admin/ai/flags/:flagId', '/admin/ai/flags/1'],
	['GET', '/admin/ai/usage/summary', '/admin/ai/usage/summary'],
	['GET', '/admin/ai/usage/series', '/admin/ai/usage/series'],
	['GET', '/admin/ai/usage/top-users', '/admin/ai/usage/top-users'],
	['GET', '/admin/ai/requests', '/admin/ai/requests'],
	['GET', '/admin/ai/requests/:requestId', '/admin/ai/requests/6f1c2a9e-0b7d-4a51-9c43-2f8e1d5a7b10'],
	['GET', '/admin/ai/settings', '/admin/ai/settings'],
	['PUT', '/admin/ai/settings', '/admin/ai/settings'],
	['GET', '/admin/ai/users/:userId/quota', '/admin/ai/users/student1/quota'],
	['PUT', '/admin/ai/users/:userId/quota', '/admin/ai/users/student1/quota'],
	['GET', '/admin/ai/knowledge', '/admin/ai/knowledge'],
	['POST', '/admin/ai/knowledge', '/admin/ai/knowledge'],
	['DELETE', '/admin/ai/knowledge/:sourceType/:sourceId', '/admin/ai/knowledge/faq/x']
];

async function call(method: string, path: string, sub: string | null) {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (sub) headers.Authorization = `Bearer ${token(sub)}`;
	const res = await fetch(base + path, { method, headers, body: ['GET', 'DELETE'].includes(method) ? undefined : '{}' });
	const body = await res.json().catch(() => ({})) as any;
	return { status: res.status, body };
}

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	world.users.get('admin2')!.active = false;
	world.force('admin', 'ai.flags.review');
	world.force('admin', 'ai.usage.read');
	world.force('admin', 'ai.settings.manage');
	world.force('admin', 'ai.knowledge.manage');
	const config = new FakeAdminConfigStore(world);
	const users = new FakeAdminUserStore(world);
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: new WorldAccessStore(world),
		adminUserStore: users,
		adminRoleStore: new FakeAdminRoleStore(world),
		accountPermissionStore: new FakeAccountPermissionStore(world),
		adminAuditStore: new FakeAdminAuditStore(world),
		adminConfigStore: config,
		adminImportStore: new FakeAdminImportStore(world, users, config),
		adminReportStore: new FakeAdminReportStore(),
		adminLookupStore: new FakeAdminLookupStore(),
		adminAiFlagStore: new FakeAdminAiFlagStore(),
		adminAiStore: new FakeAdminAiStore(),
		adminOrganizationMemberStore: { list: async () => ({ kind: 'not_found' }), assign: async () => ({ kind: 'not_found' }), end: async () => ({ kind: 'not_found' }) },
		quiet: true
	});
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => {
	console.error = realError;
	server.close();
});

test('no administration route is reachable without a token (401)', async () => {
	for (const [method, , path] of OPERATIONS) {
		const res = await call(method, path, null);
		assert.equal(res.status, 401, `${method} ${path}`);
		assert.equal(res.body.success, false);
	}
});

test('a student and a manager are refused on every route (403 FORBIDDEN)', async () => {
	for (const sub of ['student1', 'manager1']) {
		for (const [method, , path] of OPERATIONS) {
			const res = await call(method, path, sub);
			// the permission of an import is the one of its resource, so it is checked after the upload is read (D-018): a
			// refused caller gets 403, or 400 for an unreadable upload; never a success. A valid upload is 403 (adminImports.test.ts).
			if (path.startsWith('/admin/imports')) { assert.ok([400, 403, 404].includes(res.status), `${sub} ${method} ${path} answered ${res.status}`); continue; }
			assert.equal(res.status, 403, `${sub} ${method} ${path}`);
			assert.equal(res.body.code, 'FORBIDDEN', `${sub} ${method} ${path}`);
		}
	}
});

test('a disabled administrator is refused on every route (403 ACCOUNT_DISABLED) although the token is valid', async () => {
	for (const [method, , path] of OPERATIONS) {
		const res = await call(method, path, 'admin2');
		assert.equal(res.status, 403, `${method} ${path}`);
		assert.equal(res.body.code, 'ACCOUNT_DISABLED', `${method} ${path}`);
	}
});

test('an enabled administrator passes the guards on every route', async () => {
	for (const [method, , path] of OPERATIONS) {
		const res = await call(method, path, 'admin');
		assert.ok(![401, 403, 405].includes(res.status), `${method} ${path} answered ${res.status}`);
	}
});

test('a wrong method is refused with 405 and an Allow header before any account is looked at', async () => {
	const res = await fetch(`${base}/admin/reports/overview`, { method: 'DELETE', headers: { Authorization: `Bearer ${token('student1')}` } });
	assert.equal(res.status, 405);
	assert.ok(res.headers.get('allow'));
});

test('the matrix covers every route the administration route files declare', () => {
	const dir = new URL('../../src/routes/', import.meta.url);
	const mounts = new Map<string, string>(); // route factory name -> mount prefix
	const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
	for (const m of app.matchAll(/app\.use\('(\/api\/v1\/admin\/[^']*)',\s*(create\w+)\(/g)) mounts.set(m[2], m[1].replace('/api/v1', ''));
	const declared = new Set<string>();
	for (const file of readdirSync(dir).filter(f => /^Admin\w+\.ts$/.test(f))) {
		const source = readFileSync(new URL(file, dir), 'utf8');
		for (const part of source.split(/(?=export function create\w+)/)) {
			const factory = /^export function (create\w+)/.exec(part)?.[1];
			const prefix = factory ? mounts.get(factory) : undefined;
			if (!prefix) continue;
			for (const m of part.matchAll(/router\.all\('([^']*)'/g)) declared.add(m[1] === '/' ? prefix : prefix + m[1]);
		}
	}
	const covered = new Set(OPERATIONS.map(o => o[1]));
	assert.ok(declared.size >= 18, 'route files were found');
	for (const route of declared) assert.ok(covered.has(route), `route ${route} is not in the access matrix`);
});

test('no password or hash reaches the audit trail or an audit response (T085)', async () => {
	const headers = { Authorization: `Bearer ${token('admin')}`, 'Content-Type': 'application/json' };
	const created = await fetch(`${base}/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email: 'audit.check@example.com', fullName: 'Audit Check', role: 'manager', initialPassword: 'Plain-Secret-77' }) });
	assert.equal(created.status, 201);
	const userId = (await created.json() as any).data.id;
	await fetch(`${base}/admin/users/${userId}/temporary-password`, { method: 'POST', headers, body: JSON.stringify({ reason: 'Lost the first one' }) });
	await fetch(`${base}/admin/users/${userId}/status`, { method: 'PATCH', headers, body: JSON.stringify({ status: 'inactive', reason: 'Left' }) });
	const stored = JSON.stringify(world.audit);
	assert.ok(world.audit.some(a => a.entityId === userId), 'the changes were audited');
	assert.ok(!stored.includes('Plain-Secret-77') && !/password_?hash|"hash"/i.test(stored), 'no secret in stored audit values');
	const listed = await (await fetch(`${base}/admin/audit-logs?pageSize=100`, { headers })).text();
	assert.ok(!listed.includes('Plain-Secret-77') && !/password_?hash/i.test(listed), 'no secret in the audit response');
});
