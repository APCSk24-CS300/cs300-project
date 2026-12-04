import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'admin-config-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAdminRoleStore, FakeAdminAuditStore, FakeAdminImportStore } = await import('../helpers/adminWorld.ts');
const { FakeAdminConfigStore, FakeConfigState } = await import('../helpers/adminConfigFake.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let config: InstanceType<typeof FakeAdminConfigStore>;
let server: Server, base: string;
const realError = console.error;

const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'admin-config-test-secret')}` });
const jsonAuth = (sub: string, extra: Record<string, string> = {}) => ({ ...auth(sub), 'Content-Type': 'application/json', ...extra });
const UNDOCUMENTED = [405, 415, 503];

async function call(method: string, path: string, sub: string | null, init: { body?: unknown, headers?: Record<string, string> } = {}) {
	const headers = sub === null ? {} : init.body === undefined && !init.headers ? auth(sub) : { ...jsonAuth(sub), ...init.headers };
	const res = await fetch(base + path, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
	const body = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract(method, path, res.status, body);
	return { status: res.status, body, etag: res.headers.get('etag') };
}

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	config = new FakeAdminConfigStore(world);
	const users = new FakeAdminUserStore(world);
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: new WorldAccessStore(world),
		adminUserStore: users,
		adminRoleStore: new FakeAdminRoleStore(world),
		adminAuditStore: new FakeAdminAuditStore(world),
		adminConfigStore: config,
		adminImportStore: new FakeAdminImportStore(world, users, config),
		quiet: true
	});
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => {
	console.error = realError;
	server.close();
});

beforeEach(() => {
	Object.assign(world, FakeAdminWorld.default());
	world.now = () => Date.now();
	Object.assign(config.state, new FakeConfigState());
});

const policy = (over: Record<string, unknown> = {}) => ({ semesterId: '20262', activationAt: '2027-02-01T00:00:00+07:00', weight: 1, minPoints: 0, maxPoints: 10, semesterCap: 30, ...over });

test('access: 401, 403 for student and manager, 405 with Allow', async () => {
	assert.equal((await call('GET', '/admin/activity-categories', null)).status, 401);
	assert.equal((await call('GET', '/admin/activity-categories', 'student1')).body.code, 'FORBIDDEN');
	assert.equal((await call('GET', '/admin/score-criteria', 'manager1')).status, 403);
	const res = await fetch(`${base}/admin/activity-categories`, { method: 'PUT', headers: auth('admin') });
	assert.equal(res.status, 405);
	assert.equal(res.headers.get('allow'), 'GET,POST');
});

test('categories: list with usage, create, rename with If-Match, duplicate and stale version', async () => {
	const list = await call('GET', '/admin/activity-categories', 'admin');
	assert.deepEqual(list.body.data.map((c: any) => [c.name, c.activityCount]), [['Volunteering', 3], ['Research', 0]]);
	assert.equal((await call('GET', '/admin/activity-categories?includeInactive=maybe', 'admin')).status, 400);

	const created = await call('POST', '/admin/activity-categories', 'admin', { body: { name: ' Sports ', description: 'Teams' } });
	assert.equal(created.status, 201);
	assert.equal(created.body.data.name, 'Sports');
	assert.equal(created.etag, '"1"');
	assert.equal((await call('POST', '/admin/activity-categories', 'admin', { body: { name: 'sports' } })).body.code, 'DUPLICATE_VALUE');
	assert.equal((await call('POST', '/admin/activity-categories', 'admin', { body: { name: ' ' } })).status, 400);
	assert.equal((await call('POST', '/admin/activity-categories', 'admin', { body: { name: 'x'.repeat(101) } })).status, 400);

	const id = created.body.data.id;
	const renamed = await call('PATCH', `/admin/activity-categories/${id}`, 'admin', { body: { name: 'Sports and games' }, headers: { 'If-Match': '"1"' } });
	assert.equal(renamed.status, 200);
	assert.equal(renamed.etag, '"2"');
	const stale = await call('PATCH', `/admin/activity-categories/${id}`, 'admin', { body: { description: 'Late' }, headers: { 'If-Match': '"1"' } });
	assert.equal(stale.status, 412);
	assert.equal(stale.body.current.name, 'Sports and games');
	assert.equal((await call('PATCH', `/admin/activity-categories/${id}`, 'admin', { body: {} })).status, 400);
	assert.equal((await call('PATCH', '/admin/activity-categories/999', 'admin', { body: { name: 'x' } })).status, 404);
	assert.deepEqual(world.audit.filter(a => a.entityType === 'ActivityCategory').map(a => a.action), ['category.create', 'category.update']);
});

test('a category used by activities cannot be removed, an unused one is deactivated (UC-30 A6)', async () => {
	const blocked = await call('DELETE', '/admin/activity-categories/1', 'admin');
	assert.equal(blocked.status, 409);
	assert.equal(blocked.body.code, 'CATEGORY_IN_USE');
	assert.equal((await call('PATCH', '/admin/activity-categories/1', 'admin', { body: { isActive: false } })).body.code, 'CATEGORY_IN_USE');
	assert.equal(config.state.categories[0].active, true);

	const done = await call('DELETE', '/admin/activity-categories/2', 'admin');
	assert.equal(done.status, 200);
	assert.equal((await call('GET', '/admin/activity-categories', 'admin')).body.data.length, 1);
	assert.equal((await call('GET', '/admin/activity-categories?includeInactive=true', 'admin')).body.data.length, 2);
	assert.equal((await call('PATCH', '/admin/activity-categories/2', 'admin', { body: { isActive: true } })).body.data.isActive, true);
	assert.equal((await call('DELETE', '/admin/activity-categories/999', 'admin')).status, 404);
});

test('criteria: list with policy versions and award counts, create, update, deactivate', async () => {
	const list = await call('GET', '/admin/score-criteria', 'admin');
	const community = list.body.data.find((c: any) => c.code === 'SEED-COMMUNITY');
	assert.equal(community.awardCount, 5);
	assert.deepEqual([community.policyVersions[0].status, community.policyVersions[0].isUsed], ['active', true]);
	const one = await call('GET', '/admin/score-criteria/1', 'admin');
	assert.equal(one.etag, '"1"');
	assert.equal((await call('GET', '/admin/score-criteria/999', 'admin')).status, 404);

	const created = await call('POST', '/admin/score-criteria', 'admin', { body: { code: 'NEW-CRIT', name: 'New criterion' } });
	assert.equal(created.status, 201);
	assert.equal((await call('POST', '/admin/score-criteria', 'admin', { body: { code: 'new-crit', name: 'Again' } })).body.code, 'DUPLICATE_VALUE');
	assert.equal((await call('POST', '/admin/score-criteria', 'admin', { body: { code: 'bad code!', name: 'x' } })).status, 400);
	const id = created.body.data.id;
	assert.equal((await call('PATCH', `/admin/score-criteria/${id}`, 'admin', { body: { name: 'Renamed' }, headers: { 'If-Match': '"1"' } })).body.data.name, 'Renamed');
	assert.equal((await call('PATCH', `/admin/score-criteria/${id}`, 'admin', { body: { name: 'Late' }, headers: { 'If-Match': '"1"' } })).status, 412);
	assert.equal((await call('DELETE', `/admin/score-criteria/${id}`, 'admin')).status, 200);
	assert.equal((await call('GET', '/admin/score-criteria', 'admin')).body.data.some((c: any) => c.id === id), false);
});

test('policy versions: a new range is a draft with an effective semester, never an edit of a used version', async () => {
	assert.equal((await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy({ minPoints: 12, maxPoints: 8 }) })).status, 400);
	assert.equal((await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy({ semesterCap: -1 }) })).status, 400);
	assert.equal((await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy({ semesterId: '30000' }) })).status, 400);
	assert.equal((await call('POST', '/admin/score-criteria/999/policy-versions', 'admin', { body: policy() })).status, 404);

	const created = await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy() });
	assert.equal(created.status, 201);
	assert.equal(created.body.data.status, 'draft');
	assert.equal(created.body.data.isUsed, false);
	const same = await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy() });
	assert.equal(same.status, 409);
	assert.equal(same.body.code, 'DUPLICATE_VALUE');
	const usedTime = await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy({ semesterId: '20261', activationAt: '2026-09-01T00:00:00+07:00' }) });
	assert.equal(usedTime.body.code, 'POLICY_VERSION_IMMUTABLE');
	const other = await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy({ activationAt: '2027-03-01T00:00:00+07:00' }) });
	assert.equal(other.status, 201, 'a second version in the same semester is fine when the activation time differs');
	assert.equal((await call('GET', '/admin/score-criteria/1/policy-versions', 'admin')).body.data.length, 3);
});

test('future-semester configuration: scheduled, the current rule stays active, history is unchanged', async () => {
	const before = JSON.stringify(config.state.versions.find(v => v.id === '1'));
	const created = await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy({ semesterId: '20261', activationAt: '2027-01-10T00:00:00+07:00', maxPoints: 20 }) });
	const id = created.body.data.id;
	const preview = await call('POST', `/admin/score-criteria/1/policy-versions/${id}/preview`, 'admin');
	assert.equal(preview.status, 200);
	assert.deepEqual(preview.body.data.affectedSemesters, ['20261']);
	assert.equal(preview.body.data.currentVersion.id, '1');
	assert.equal(preview.body.data.existingAwardCount, 5);
	assert.equal(JSON.stringify(config.state.versions.find(v => v.id === '1')), before, 'preview changes nothing');

	const activated = await call('POST', `/admin/score-criteria/1/policy-versions/${id}/activate`, 'admin', { body: { reason: 'Next term rules' } });
	assert.equal(activated.status, 200);
	assert.equal(activated.body.data.status, 'scheduled');
	const versions = (await call('GET', '/admin/score-criteria/1/policy-versions', 'admin')).body.data;
	assert.equal(versions.find((v: any) => v.id === '1').status, 'active', 'the current configuration stays active until the effective time');
	assert.equal(JSON.stringify(config.state.versions.find(v => v.id === '1')), before, 'the used version is untouched');
	assert.equal(config.state.awardsByCriterion.get('1'), 5);

	const again = await call('POST', `/admin/score-criteria/1/policy-versions/${id}/activate`, 'admin', { body: {} });
	assert.equal(again.status, 409);
	assert.equal(again.body.code, 'INVALID_STATE');
	assert.equal((await call('POST', '/admin/score-criteria/1/policy-versions/999/activate', 'admin', { body: {} })).status, 404);
});

test('activating a version that is already in effect supersedes the earlier one without touching awards', async () => {
	const created = await call('POST', '/admin/score-criteria/1/policy-versions', 'admin', { body: policy({ semesterId: '20261', activationAt: '2026-10-01T00:00:00+07:00', maxPoints: 15 }) });
	const id = created.body.data.id;
	const stale = await call('POST', `/admin/score-criteria/1/policy-versions/${id}/activate`, 'admin', { body: {}, headers: { 'If-Match': '"9"' } });
	assert.equal(stale.status, 412);
	const preview = await call('POST', `/admin/score-criteria/1/policy-versions/${id}/preview`, 'admin');
	assert.ok(preview.body.data.warnings.some((w: string) => /immediately/.test(w)));
	const activated = await call('POST', `/admin/score-criteria/1/policy-versions/${id}/activate`, 'admin', { body: {}, headers: { 'If-Match': '"1"' } });
	assert.equal(activated.body.data.status, 'active');
	const versions = (await call('GET', '/admin/score-criteria/1/policy-versions', 'admin')).body.data;
	assert.equal(versions.find((v: any) => v.id === '1').status, 'superseded');
	assert.equal(versions.find((v: any) => v.id === '1').isUsed, true);
	assert.equal(config.state.awardsByCriterion.get('1'), 5);
	assert.deepEqual(world.audit.filter(a => a.entityType === 'ScoringPolicyVersion').map(a => a.action), ['policy.create', 'policy.activate']);
});

test('a failed write changes nothing and answers 503; retry works', async () => {
	world.failNextWrite = true;
	assert.equal((await call('POST', '/admin/activity-categories', 'admin', { body: { name: 'Clubs' } })).status, 503);
	assert.equal(config.state.categories.length, 2);
	assert.equal(world.audit.length, 0);
	assert.equal((await call('POST', '/admin/activity-categories', 'admin', { body: { name: 'Clubs' } })).status, 201);
});

test('configuration imports over HTTP: permission is criteria.manage, review shows impact, confirm applies valid rows once', async () => {
	const upload = async (sub: string, resource: string, text: string) => {
		const form = new FormData();
		form.append('resource', resource);
		form.append('file', new Blob([text]), 'file.csv');
		const res = await fetch(`${base}/admin/imports`, { method: 'POST', headers: auth(sub), body: form });
		const body = await res.json() as any;
		assertMatchesContract('POST', '/admin/imports', res.status, body);
		return { status: res.status, body };
	};
	assert.equal((await upload('manager1', 'activity-categories', 'name\nSports')).status, 403);
	const res = await upload('admin', 'activity-categories', 'name,description,isActive\nSports,Teams,true\nVolunteering,,false\n,,');
	assert.equal(res.status, 201);
	assert.deepEqual(res.body.data.rows.map((r: any) => r.status), ['valid', 'invalid']);
	assert.equal(res.body.data.rows[1].errors[0].code, 'CATEGORY_IN_USE');
	assert.deepEqual(res.body.data.impact, { affectedSemesters: [], affectedRecords: 0 });
	const id = res.body.data.id;
	const done = await call('POST', `/admin/imports/${id}/confirm`, 'admin');
	assert.equal(done.status, 200);
	assert.deepEqual([done.body.data.result.created, done.body.data.result.skipped], [1, 1]);
	assert.equal(config.state.categories.length, 3);
	const repeat = await call('POST', `/admin/imports/${id}/confirm`, 'admin');
	assert.equal(repeat.status, 200);
	assert.equal(config.state.categories.length, 3);
});
