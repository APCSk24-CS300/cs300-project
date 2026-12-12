import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'manager-reports-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, ManagerReportFake } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof ManagerWorld>;
let reports: InstanceType<typeof ManagerReportFake>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'manager-reports-test-secret')}` });
const UNDOCUMENTED = [405];

async function get(path: string, sub: string | null) {
	const res = await fetch(base + path, { headers: sub ? auth(sub) : {} });
	const body = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract('GET', path, res.status, body);
	return { status: res.status, body, cache: res.headers.get('cache-control') };
}
const DEPT = 'scope=department&organizationId=1&from=2026-12-01&to=2026-12-31';
const area = (a: string, query = DEPT, who: string | null = 'M1') => get(`/manager/reports/${a}?${query}`, who);

before(() => { console.error = () => {}; });
beforeEach(() => {
	world = ManagerWorld.default();
	reports = new ManagerReportFake(world);
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, managerReportStore: reports, quiet: true });
	server?.close();
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

test('access: 401, a student and an administrator are refused (403), only activity.reports.view opens the reports, never cached', async () => {
	for (const a of ['activities', 'registrations', 'training-scores']) {
		assert.equal((await area(a, DEPT, null)).status, 401, a);
		assert.equal((await area(a, DEPT, 'S1')).body.code, 'FORBIDDEN', a);
		assert.equal((await area(a, DEPT, 'ADMIN')).status, 403, a);
		assert.equal((await area(a)).cache, 'no-store', a);
	}
	assert.equal((await fetch(`${base}/manager/reports/activities`, { method: 'POST', headers: auth('M1') })).status, 405);
});

test('department: activities, with a status breakdown and a row per activity', async () => {
	const out = await area('activities');
	assert.equal(out.status, 200);
	assert.deepEqual(out.body.data.totals, { activities: 7, sessions: 7 }, 'the faculty report includes the club below it (D-055)');
	assert.deepEqual(out.body.data.byStatus, { published: 4, completed: 1, ongoing: 1, cancelled: 1 });
	assert.equal(out.body.data.breakdown.length, 7);
	assert.ok(!out.body.data.breakdown.some((b: any) => b.activityId === 'ACT-DRAFT'), 'a draft without a session or opening time is not in the period');
	assert.deepEqual(out.body.data.period, { from: '2026-12-01', to: '2026-12-31' });
	assert.equal(out.body.data.scope, 'department');
});

test('department: registrations are separate counts, never summed, with attendance and verified participation', async () => {
	const out = await area('registrations');
	assert.deepEqual(out.body.data.registrations, { confirmed: 5, waitlisted: 1, cancelled: 1, pendingApproval: 0, rejected: 1 });
	assert.deepEqual(out.body.data.attendance, { attended: 2, absent: 1 });
	assert.deepEqual(out.body.data.participation, { verified: 1 });
	const act1 = out.body.data.breakdown.find((b: any) => b.activityId === 'ACT-1');
	assert.deepEqual([act1.confirmed, act1.waitlisted, act1.cancelled], [3, 1, 1]);
});

test('department: the distribution counts students in five fixed bands from verified awards only', async () => {
	const out = await area('training-scores');
	assert.deepEqual(out.body.data.distribution.map((d: any) => [d.band, d.students]), [['0-49', 0], ['50-64', 0], ['65-79', 0], ['80-89', 1], ['90-100', 0]]);
	assert.equal(out.body.data.coverage.noRecords,2);
	assert.equal(out.body.data.verifiedAwards, 1);
});

test('one activity as scope gives the same measures for that activity only', async () => {
	const out = await area('registrations', 'scope=activity&activityId=ACT-1&from=2026-12-01&to=2026-12-31');
	assert.equal(out.status, 200);
	assert.equal(out.body.data.scope, 'activity');
	assert.deepEqual(out.body.data.registrations, { confirmed: 3, waitlisted: 1, cancelled: 1, pendingApproval: 0, rejected: 1 });
	assert.equal(out.body.data.breakdown.length, 1);
});

test('no data in the period is zeros and empty lists, never an estimate', async () => {
	const q = 'scope=department&organizationId=1&from=2025-01-01&to=2025-01-31';
	assert.deepEqual((await area('activities', q)).body.data.totals, { activities: 0, sessions: 0 });
	const regs = (await area('registrations', q)).body.data;
	assert.deepEqual(regs.registrations, { confirmed: 0, waitlisted: 0, cancelled: 0, pendingApproval: 0, rejected: 0 });
	assert.deepEqual(regs.breakdown, []);
	assert.ok((await area('training-scores', q)).body.data.distribution.every((d: any) => d.students === 0));
});

test('the period is checked: a missing, invalid or backwards date and more than 366 days are 400 with the field named', async () => {
	const bad = async (query: string, field: string, code: string) => {
		const out = await area('activities', query);
		assert.equal(out.status, 400, query);
		assert.ok(out.body.errors.some((e: any) => e.field === field && e.code === code), `${query} ${JSON.stringify(out.body.errors)}`);
	};
	await bad('scope=department&organizationId=1&to=2026-12-31', 'from', 'REQUIRED');
	await bad('scope=department&organizationId=1&from=2026-12-01', 'to', 'REQUIRED');
	await bad('scope=department&organizationId=1&from=2026-12-31&to=2026-12-01', 'to', 'INVALID_RANGE');
	await bad('scope=department&organizationId=1&from=2026-02-30&to=2026-12-01', 'from', 'INVALID_VALUE');
	await bad('scope=department&organizationId=1&from=2025-01-01&to=2026-12-31', 'to', 'INVALID_RANGE');
	await bad('scope=department&from=2026-12-01&to=2026-12-31', 'organizationId', 'REQUIRED');
	await bad('scope=activity&from=2026-12-01&to=2026-12-31', 'activityId', 'REQUIRED');
	await bad('scope=everything&from=2026-12-01&to=2026-12-31', 'scope', 'INVALID_VALUE');
	assert.equal(reports.calls, 0, 'nothing was queried for a bad request');
	const edge = await area('activities', 'scope=department&organizationId=1&from=2026-01-01&to=2027-01-02');
	assert.equal(edge.status, 200, 'exactly 366 days is allowed');
});

test('scope: a department the manager does not belong to is 403 and an activity of another organization is 404, both audited and never queried', async () => {
	assert.equal((await area('activities', 'scope=department&organizationId=2&from=2026-12-01&to=2026-12-31', 'M1')).status, 403);
	assert.equal((await area('activities', DEPT, 'M3')).status, 403);
	assert.equal((await area('registrations', DEPT, 'M4')).status, 403);
	assert.equal((await area('registrations', 'scope=activity&activityId=ACT-1&from=2026-12-01&to=2026-12-31', 'M4')).status, 404);
	assert.equal((await area('registrations', 'scope=activity&activityId=ACT-OTHER&from=2026-12-01&to=2026-12-31', 'M1')).status, 404);
	assert.equal((await area('registrations', 'scope=activity&activityId=NOPE&from=2026-12-01&to=2026-12-31', 'M1')).status, 404);
	assert.equal(reports.calls, 0);
	assert.ok(world.audit.filter(a => a.action === 'access_denied').length >= 4);
	// a member of the department who is not linked to any activity may still read the department report
	assert.equal((await area('activities', DEPT, 'M2')).status, 200);
});

test('a failed aggregation is an error with no values; the next request works again (UC-20 A5)', async () => {
	reports.fail = true;
	const out = await area('registrations');
	assert.equal(out.status, 503);
	assert.equal(out.body.code, 'SERVICE_UNAVAILABLE');
	assert.equal(out.body.data, undefined);
	reports.fail = false;
	assert.equal((await area('registrations')).status, 200);
});
