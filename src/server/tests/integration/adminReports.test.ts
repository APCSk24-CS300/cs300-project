import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'admin-reports-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeAdminWorld, WorldAccessStore, FakeAdminUserStore, FakeAdminRoleStore, FakeAdminAuditStore } = await import('../helpers/adminWorld.ts');
const { FakeAdminReportStore } = await import('../helpers/adminReportFake.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof FakeAdminWorld>;
let reports: InstanceType<typeof FakeAdminReportStore>;
let server: Server, base: string;
const realError = console.error;

const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'admin-reports-test-secret')}` });
const UNDOCUMENTED = [405, 503];

async function get(path: string, sub: string | null) {
	const res = await fetch(base + path, { headers: sub ? auth(sub) : {} });
	const body = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract('GET', path, res.status, body);
	return { status: res.status, body, cache: res.headers.get('cache-control') };
}

before(() => {
	console.error = () => {};
	world = FakeAdminWorld.default();
	reports = new FakeAdminReportStore();
	const app = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any,
		adminAccessStore: new WorldAccessStore(world),
		adminUserStore: new FakeAdminUserStore(world),
		adminRoleStore: new FakeAdminRoleStore(world),
		adminAuditStore: new FakeAdminAuditStore(world),
		adminReportStore: reports,
		quiet: true
	});
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => {
	console.error = realError;
	server.close();
});

const PATHS = ['overview', 'activities', 'registrations', 'training-scores'];

test('access: 401, 403 for student and manager, 405, and the permission is read on every request', async () => {
	for (const p of PATHS) {
		assert.equal((await get(`/admin/reports/${p}`, null)).status, 401, p);
		assert.equal((await get(`/admin/reports/${p}`, 'student1')).body.code, 'FORBIDDEN', p);
		assert.equal((await get(`/admin/reports/${p}`, 'manager1')).status, 403, p);
	}
	const res = await fetch(`${base}/admin/reports/overview`, { method: 'POST', headers: auth('admin') });
	assert.equal(res.status, 405);
	assert.equal(res.headers.get('allow'), 'GET');
	// granting reports.view to the account flips the very next call
	world.force('manager1', 'reports.view');
	assert.equal((await get('/admin/reports/overview', 'manager1')).status, 200);
	world.force('manager1', 'reports.view', false);
	assert.equal((await get('/admin/reports/overview', 'manager1')).status, 403);
});

test('registrations: confirmed, waitlisted and cancelled are separate counts, grouped by Monday week, and never cached', async () => {
	const res = await get('/admin/reports/registrations', 'admin');
	assert.equal(res.status, 200);
	assert.equal(res.cache, 'no-store');
	assert.deepEqual(res.body.data.totals, { confirmed: 2, waitlisted: 1, cancelled: 1 });
	assert.deepEqual(res.body.data.weekly, [
		{ weekStart: '2026-09-07', confirmed: 1, waitlisted: 1, cancelled: 0 },
		{ weekStart: '2026-09-14', confirmed: 0, waitlisted: 0, cancelled: 1 },
		{ weekStart: '2026-10-05', confirmed: 1, waitlisted: 0, cancelled: 0 }
	]);
	assert.ok(!('total' in res.body.data.totals), 'no summed total');
});

test('registrations: semester, date range, organization and academic year narrow the scope', async () => {
	assert.deepEqual((await get('/admin/reports/registrations?semesterId=20262', 'admin')).body.data.totals, { confirmed: 0, waitlisted: 0, cancelled: 0 });
	assert.deepEqual((await get('/admin/reports/registrations?from=2026-09-08&to=2026-09-30', 'admin')).body.data.totals, { confirmed: 0, waitlisted: 1, cancelled: 1 });
	assert.deepEqual((await get('/admin/reports/registrations?organizationId=2', 'admin')).body.data.totals, { confirmed: 1, waitlisted: 0, cancelled: 0 });
	assert.equal((await get('/admin/reports/registrations?academicYear=2026-2027', 'admin')).body.data.totals.confirmed, 2);
	assert.equal((await get('/admin/reports/registrations?academicYear=2030-2031', 'admin')).body.data.totals.confirmed, 0);
});

test('no matching records is a zero-data answer, not an error (UC-31 A3)', async () => {
	const res = await get('/admin/reports/registrations?from=2030-01-01&to=2030-01-31', 'admin');
	assert.equal(res.status, 200);
	assert.deepEqual(res.body.data, { totals: { confirmed: 0, waitlisted: 0, cancelled: 0 }, weekly: [] });
	const scores = await get('/admin/reports/training-scores?from=2030-01-01', 'admin');
	assert.equal(scores.body.data.averageScore, null);
	assert.equal(scores.body.data.coverage.noRecords,3);
	assert.deepEqual(scores.body.data.distribution.map((b: any) => b.studentCount), [0, 0, 0, 0, 0]);
});

test('training scores: five bands for scored students and separate coverage', async () => {
	const res = await get('/admin/reports/training-scores?semesterId=20261', 'admin');
	assert.equal(res.status, 200);
	assert.equal(res.body.data.semesterId, '20261');
	assert.equal(res.body.data.totalStudents, 3);
	assert.equal(res.body.data.averageScore, 77.5);
	assert.equal(res.body.data.coverage.noRecords,1);
	assert.deepEqual(res.body.data.distribution, [
		{ range: '0-49', studentCount: 0 }, { range: '50-64', studentCount: 0 }, { range: '65-79', studentCount: 1 },
		{ range: '80-89', studentCount: 1 }, { range: '90-100', studentCount: 0 }
	]);
	const org = await get('/admin/reports/training-scores?organizationId=1', 'admin');
	assert.deepEqual(org.body.data.distribution.map((b: any) => b.studentCount), [0, 1, 0, 0, 0], 'only awards of activities of that organization count');
});

test('activities and overview', async () => {
	const res = await get('/admin/reports/activities', 'admin');
	assert.deepEqual(res.body.data.totals, { activities: 3, published: 1, completed: 1, cancelled: 1, registrationsConfirmed: 2, verifiedParticipations: 1 });
	assert.deepEqual(res.body.data.byStatus.map((s: any) => [s.status, s.count]), [['cancelled', 1], ['completed', 1], ['published', 1]]);
	assert.deepEqual(res.body.data.byCategory.map((c: any) => [c.name, c.count]), [['Research', 1], ['Volunteering', 2]]);
	assert.deepEqual(res.body.data.byOrganization.map((o: any) => [o.name, o.count]), [['Chess club', 1], ['Faculty of IT', 2]]);
	const scoped = await get('/admin/reports/activities?semesterId=20261', 'admin');
	assert.equal(scoped.body.data.totals.activities, 2);
	const overview = await get('/admin/reports/overview', 'admin');
	assert.deepEqual(overview.body.data, { totalUsers: 5, totalStudents: 3, totalManagers: 1, totalActivities: 3, totalRegistrations: 2 });
});

test('invalid filters are 400 before anything is read: end before start, bad dates, bad ids', async () => {
	for (const q of ['from=2026-12-02&to=2026-12-01', 'from=yesterday', 'to=2026-02-31', 'academicYear=2026-2028', 'academicYear=2026', 'semesterId=abc', 'organizationId=x']) {
		const res = await get(`/admin/reports/registrations?${q}`, 'admin');
		assert.equal(res.status, 400, q);
		assert.equal(res.body.code, 'VALIDATION_FAILED');
	}
	assert.equal((await get('/admin/reports/registrations?from=2026-12-02&to=2026-12-01', 'admin')).body.errors[0].field, 'to');
});

test('a failing data source is an error, never stale or zero figures (UC-31 A5)', async () => {
	reports.fail = true;
	for (const p of PATHS) {
		const res = await get(`/admin/reports/${p}`, 'admin');
		assert.equal(res.status, 503, p);
		assert.equal(res.body.code, 'SERVICE_UNAVAILABLE');
		assert.equal(res.body.data, undefined);
	}
	reports.fail = false;
	assert.equal((await get('/admin/reports/overview', 'admin')).status, 200);
});
