import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// The access matrix of the manager area (spec 007, FR-001 to FR-004, SC-003): every operation against every kind of caller, with the
// fixture managers of D-055: M1 linked to ACT-1 (faculty IT), M2 and MF faculty managers of IT but not linked, M3 with no membership, M4 a club manager of
// another organization, MC the club manager of IT Club (below IT), MO the office manager (every organization, no link).
// Permissions: activity.manage opens the activity operations, activity.reports.view (new in 007, manager role only) opens the reports and exports;
// the admin permission reports.view is not accepted for them.
process.env.JWT_SECRET = 'manager-matrix-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, publicationFixture, ManagerImportFake, ManagerReportFake, MemoryFileStorage } = await import('../helpers/managerWorld.ts');
const { FakeOrgMemberStore } = await import('../helpers/orgMemberFake.ts');

let world: InstanceType<typeof ManagerWorld>;
let access: ReturnType<InstanceType<typeof ManagerWorld>['accessStore']>;
let server: Server, base: string;
const realError = console.error;
const token = (sub: string) => `Bearer ${jwt.sign({ sub }, 'manager-matrix-test-secret')}`;

before(() => {
	console.error = () => {};
	world = ManagerWorld.default();
	access = world.accessStore();
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: access, managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, activityAttachmentStore: world.attach, attachmentFileStorage: new MemoryFileStorage(), adminOrganizationMemberStore: new FakeOrgMemberStore(world), managerImportStore: new ManagerImportFake(world), managerReportStore: new ManagerReportFake(world), trainingSectionStore: { listCurrent: async () => ({ policyKey: 'hcmus-1028-2020-v1', items: [] }), titleOf: async () => null }, quiet: true });
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

type Caller = 'anon' | 'S1' | 'ADMIN' | 'M1' | 'M2' | 'M3' | 'M4' | 'MC' | 'MF' | 'MO';
interface Op { key: string, method: string, path: string, body?: unknown, ifMatch?: boolean, expect: Partial<Record<Caller, number>> }

const ALL_MANAGERS_OK = { M1: 200, M2: 200, M3: 200, M4: 200, MC: 200, MF: 200, MO: 200 };
const NOT_MANAGER = { anon: 401, S1: 403, ADMIN: 403 };
const ADMIN_ONLY = { anon: 401, S1: 403, M1: 403, M2: 403, M3: 403, M4: 403, MC: 403, MF: 403, MO: 403 };
const NO_ATTENDANCE_PERMISSION = { ...NOT_MANAGER, M1: 403, M2: 403, M3: 403, M4: 403, MC: 403, MF: 403, MO: 403 };
const REPORT_ACCESS = { M1: 200, M2: 200, M3: 403, M4: 403, MC: 403, MF: 200, MO: 200 };

// `key` is the route as the routers declare it, so the coverage scan below can tell when an operation is missing here.
const OPS: Op[] = [
	...[
		['GET', '/manager/activities/{activityId}/sessions/{sessionId}/attendance', '/manager/activities/ACT-1/sessions/1/attendance'],
		['POST', '/manager/activities/{activityId}/sessions/{sessionId}/attendance/previews', '/manager/activities/ACT-1/sessions/1/attendance/previews'],
		['GET', '/manager/attendance-previews/{previewId}', '/manager/attendance-previews/00000000-0000-4000-8000-000000000001'],
		['PATCH', '/manager/attendance-previews/{previewId}', '/manager/attendance-previews/00000000-0000-4000-8000-000000000001'],
		['DELETE', '/manager/attendance-previews/{previewId}', '/manager/attendance-previews/00000000-0000-4000-8000-000000000001'],
		['POST', '/manager/attendance-previews/{previewId}/confirm', '/manager/attendance-previews/00000000-0000-4000-8000-000000000001/confirm'],
		['GET', '/manager/activities/{activityId}/participation-review', '/manager/activities/ACT-1/participation-review'],
	].map(([method, template, path]) => ({ key: `${method} ${template}`, method, path, expect: NO_ATTENDANCE_PERMISSION })),
	{ key: 'GET /manager/activities', method: 'GET', path: '/manager/activities', expect: { ...NOT_MANAGER, ...ALL_MANAGERS_OK } },
	{ key: 'POST /manager/activities', method: 'POST', path: '/manager/activities', body: { title: 'Matrix', organizationId: '1' }, expect: { ...NOT_MANAGER, M1: 201, M2: 201, M3: 403, M4: 403 } },
	{ key: 'GET /manager/activities/{activityId}', method: 'GET', path: '/manager/activities/ACT-1', expect: { ...NOT_MANAGER, M1: 200, M2: 200, M3: 404, M4: 404 } },
	{ key: 'PATCH /manager/activities/{activityId}', method: 'PATCH', path: '/manager/activities/ACT-1', body: { title: 'Matrix edit' }, ifMatch: true, expect: { ...NOT_MANAGER, M1: 200, M2: 403, M3: 404, M4: 404 } },
	{ key: 'POST /manager/activities/{activityId}/publish', method: 'POST', path: '/manager/activities/ACT-DRAFT/publish', body: publicationFixture, ifMatch: true, expect: { ...NOT_MANAGER, M1: 422, M2: 403, M3: 404, M4: 404 } },
	{ key: 'POST /manager/activities/{activityId}/transitions', method: 'POST', path: '/manager/activities/ACT-1/transitions', body: { to: 'cancelled' }, ifMatch: true, expect: { ...NOT_MANAGER, M1: 200, M2: 403, M3: 404, M4: 404 } },
	// the change history (D-100): the same readers as the activity itself
	{ key: 'GET /manager/activities/{activityId}/history', method: 'GET', path: '/manager/activities/ACT-1/history', expect: { ...NOT_MANAGER, M1: 200, M2: 200, M3: 404, M4: 404 } },
	{ key: 'GET /manager/organizations', method: 'GET', path: '/manager/organizations', expect: { ...NOT_MANAGER, ...ALL_MANAGERS_OK } },
	{ key: 'GET /manager/faculties', method: 'GET', path: '/manager/faculties', expect: { ...NOT_MANAGER, ...ALL_MANAGERS_OK } },
	{ key: 'GET /manager/categories', method: 'GET', path: '/manager/categories', expect: { ...NOT_MANAGER, ...ALL_MANAGERS_OK } },
	{ key: 'GET /manager/semesters', method: 'GET', path: '/manager/semesters', expect: { ...NOT_MANAGER, ...ALL_MANAGERS_OK } },
	{ key: 'GET /manager/activities/{activityId}/announcements', method: 'GET', path: '/manager/activities/ACT-1/announcements', expect: { ...NOT_MANAGER, M1: 200, M2: 200, M3: 404, M4: 404 } },
	{ key: 'POST /manager/activities/{activityId}/announcements', method: 'POST', path: '/manager/activities/ACT-1/announcements', body: { title: 'Matrix', message: 'Hello' }, expect: { ...NOT_MANAGER, M1: 201, M2: 403, M3: 404, M4: 404 } },
	{ key: 'POST /manager/activities/{activityId}/announcements/{announcementId}/notifications/retry', method: 'POST', path: '/manager/activities/ACT-1/announcements/1/notifications/retry', expect: { ...NOT_MANAGER, M1: 404, M2: 403, M3: 404, M4: 404 } },
	// attachments (spec 007 D-050 to D-052): reads need the scope, writes also the link (or office); no attachment exists in this fixture, so an allowed caller gets 404 (or 400 for the JSON body sent to the upload)
	{ key: 'GET /manager/activities/{activityId}/attachments', method: 'GET', path: '/manager/activities/ACT-1/attachments', expect: { ...NOT_MANAGER, M1: 200, M2: 200, M3: 404, M4: 404, MC: 404, MF: 200, MO: 200 } },
	{ key: 'POST /manager/activities/{activityId}/attachments', method: 'POST', path: '/manager/activities/ACT-1/attachments', body: { x: 1 }, expect: { ...NOT_MANAGER, M1: 400, M2: 403, M3: 404, M4: 404, MC: 404, MF: 403, MO: 400 } },
	{ key: 'GET /manager/activities/{activityId}/attachments/{attachmentId}', method: 'GET', path: '/manager/activities/ACT-1/attachments/1', expect: { ...NOT_MANAGER, M1: 404, M2: 404, M3: 404, M4: 404, MC: 404, MF: 404, MO: 404 } },
	{ key: 'DELETE /manager/activities/{activityId}/attachments/{attachmentId}', method: 'DELETE', path: '/manager/activities/ACT-1/attachments/1', expect: { ...NOT_MANAGER, M1: 404, M2: 403, M3: 404, M4: 404, MC: 404, MF: 403, MO: 404 } },
	// the membership operations of the administrator (UC-29, spec 007 D-054): administrators with users.manage only, every kind of manager refused
	{ key: 'GET /admin/organizations/{organizationId}/members', method: 'GET', path: '/admin/organizations/3/members', expect: { ...ADMIN_ONLY, ADMIN: 200 } },
	{ key: 'POST /admin/organizations/{organizationId}/members', method: 'POST', path: '/admin/organizations/3/members', body: { userId: 'M3', responsibility: 'Matrix', startsAt: '2026-12-01T08:00:00+07:00', scopeLevel: 'club' }, expect: { ...ADMIN_ONLY, ADMIN: 201 } },
	{ key: 'PATCH /admin/organizations/{organizationId}/members/{membershipId}', method: 'PATCH', path: '/admin/organizations/3/members/9999', body: { endsAt: '2026-12-02T08:00:00+07:00', reason: 'Matrix' }, expect: { ...ADMIN_ONLY, ADMIN: 404 } },
	// reports and export (UC-20): the department report needs an active membership of that department, not a link to an activity
	{ key: 'GET /manager/reports/activities', method: 'GET', path: '/manager/reports/activities?scope=department&organizationId=1&from=2026-12-01&to=2026-12-31', expect: { ...NOT_MANAGER, ...REPORT_ACCESS } },
	{ key: 'GET /manager/reports/activities/export', method: 'GET', path: '/manager/reports/activities/export?scope=department&organizationId=1&from=2026-12-01&to=2026-12-31&format=csv', expect: { ...NOT_MANAGER, ...REPORT_ACCESS } },
	{ key: 'GET /manager/reports/registrations', method: 'GET', path: '/manager/reports/registrations?scope=department&organizationId=1&from=2026-12-01&to=2026-12-31', expect: { ...NOT_MANAGER, ...REPORT_ACCESS } },
	{ key: 'GET /manager/reports/registrations/export', method: 'GET', path: '/manager/reports/registrations/export?scope=department&organizationId=1&from=2026-12-01&to=2026-12-31&format=csv', expect: { ...NOT_MANAGER, ...REPORT_ACCESS } },
	{ key: 'GET /manager/reports/training-scores', method: 'GET', path: '/manager/reports/training-scores?scope=department&organizationId=1&from=2026-12-01&to=2026-12-31', expect: { ...NOT_MANAGER, ...REPORT_ACCESS } },
	{ key: 'GET /manager/reports/training-scores/export', method: 'GET', path: '/manager/reports/training-scores/export?scope=department&organizationId=1&from=2026-12-01&to=2026-12-31&format=csv', expect: { ...NOT_MANAGER, ...REPORT_ACCESS } },
	// training policy sections (spec 010): the list needs activity.manage; the AI suggestions also need ai.chat.manager_tools, which the fixture managers lack
	{ key: 'GET /manager/training-sections', method: 'GET', path: '/manager/training-sections', expect: { ...NOT_MANAGER, ...ALL_MANAGERS_OK } },
	{ key: 'POST /manager/training-sections/suggestions', method: 'POST', path: '/manager/training-sections/suggestions', body: { description: 'short' }, expect: { ...NOT_MANAGER, M1: 403, M2: 403, M3: 403, M4: 403, MC: 403, MF: 403, MO: 403 } },
	// the activity import (D-015): a session is only visible to its creator, so every manager gets 404 for an id that is not theirs
	{ key: 'POST /manager/imports', method: 'POST', path: '/manager/imports', expect: { ...NOT_MANAGER } },
	{ key: 'GET /manager/imports/{importId}', method: 'GET', path: '/manager/imports/00000000-0000-4000-8000-000000000001', expect: { ...NOT_MANAGER, M1: 404, M2: 404, M3: 404, M4: 404 } },
	{ key: 'DELETE /manager/imports/{importId}', method: 'DELETE', path: '/manager/imports/00000000-0000-4000-8000-000000000001', expect: { ...NOT_MANAGER, M1: 404, M2: 404, M3: 404, M4: 404 } },
	{ key: 'POST /manager/imports/{importId}/confirm', method: 'POST', path: '/manager/imports/00000000-0000-4000-8000-000000000001/confirm', expect: { ...NOT_MANAGER, M1: 404, M2: 404, M3: 404, M4: 404 } },
	{ key: 'GET /manager/imports/templates/activities', method: 'GET', path: '/manager/imports/templates/activities', expect: { ...NOT_MANAGER, ...ALL_MANAGERS_OK } },
	// the student read: any signed-in account, scoped by eligibility
	{ key: 'GET /activities/{activityId}/attachments/{attachmentId}', method: 'GET', path: '/activities/ACT-1/attachments/1', expect: { anon: 401, S1: 404, ADMIN: 404, M1: 404, M2: 404, M3: 404, M4: 404, MC: 404, MF: 404, MO: 404 } },
	{ key: 'GET /activities/{activityId}', method: 'GET', path: '/activities/ACT-1', expect: { anon: 401, S1: 200, ADMIN: 200, M1: 200, M2: 200, M3: 200, M4: 200, MC: 200, MF: 200, MO: 200 } }
];

const CALLERS: Caller[] = ['anon', 'S1', 'ADMIN', 'M1', 'M2', 'M3', 'M4', 'MC', 'MF', 'MO'];

// The club, faculty and office managers on the activity operations of an activity of faculty IT (ACT-1, ACT-DRAFT) and a department report of IT:
// MC (club below IT) is outside it, MF is inside but not linked (writes refused), MO is the office (writes allowed without a link, D-057).
const HIERARCHY: Record<string, Partial<Record<'MC' | 'MF' | 'MO', number>>> = {
	'POST /manager/activities': { MC: 403, MF: 201, MO: 201 },
	'GET /manager/activities/{activityId}': { MC: 404, MF: 200, MO: 200 },
	'PATCH /manager/activities/{activityId}': { MC: 404, MF: 403, MO: 200 },
	'POST /manager/activities/{activityId}/publish': { MC: 404, MF: 403, MO: 403 },
	'POST /manager/activities/{activityId}/transitions': { MC: 404, MF: 403, MO: 200 },
	'GET /manager/activities/{activityId}/history': { MC: 404, MF: 200, MO: 200 },
	'GET /manager/activities/{activityId}/announcements': { MC: 404, MF: 200, MO: 200 },
	'POST /manager/activities/{activityId}/announcements': { MC: 404, MF: 403, MO: 201 },
	'GET /manager/imports/{importId}': { MC: 404, MF: 404, MO: 404 },
	'DELETE /manager/imports/{importId}': { MC: 404, MF: 404, MO: 404 },
	'POST /manager/imports/{importId}/confirm': { MC: 404, MF: 404, MO: 404 }
};

async function run(op: Op, caller: Caller): Promise<number> {
	Object.assign(world, ManagerWorld.default()); // every case starts from the same data
	const headers: Record<string, string> = {};
	if (caller !== 'anon') headers.Authorization = token(caller);
	if (op.body !== undefined) headers['Content-Type'] = 'application/json';
	if (op.ifMatch) headers['If-Match'] = '"1"';
	const res = await fetch(base + op.path, { method: op.method, headers, body: op.body === undefined ? undefined : JSON.stringify(op.body) });
	await res.text();
	return res.status;
}

test('every operation answers every caller as the matrix says (401, 403, 404 and success)', async () => {
	const wrong: string[] = [];
	for (const op of OPS) {
		for (const caller of CALLERS) {
			const want = op.expect[caller] ?? (caller === 'MC' || caller === 'MF' || caller === 'MO' ? HIERARCHY[op.key]?.[caller] : undefined);
			if (want === undefined) continue;
			const got = await run(op, caller);
			if (got !== want) wrong.push(`${op.key} as ${caller}: expected ${want}, got ${got}`);
		}
	}
	assert.deepEqual(wrong, []);
});

test('every operation added for release 1 has an expectation for all ten callers (T131)', () => {
	const added = OPS.filter(o => /attachments|organizations\/\{organizationId\}\/members/.test(o.key));
	assert.equal(added.length, 8, 'four manager attachment operations, the student download and three membership operations');
	for (const op of added) {
		const missing = CALLERS.filter(c => (op.expect[c] ?? HIERARCHY[op.key]?.[c as 'MC']) === undefined);
		assert.deepEqual(missing, [], op.key);
	}
});

test('a refused write is audited: M2 (not linked), M3 and M4 each leave an access_denied entry', async () => {
	for (const who of ['M2', 'M3', 'M4'] as const) {
		Object.assign(world, ManagerWorld.default());
		const res = await fetch(`${base}/manager/activities/ACT-1`, { method: 'PATCH', headers: { Authorization: token(who), 'Content-Type': 'application/json', 'If-Match': '"1"' }, body: JSON.stringify({ title: 'x' }) });
		assert.ok([403, 404].includes(res.status), who);
		assert.ok(world.audit.some(a => a.action === 'access_denied' && a.actorUserId === who && a.entityId === 'ACT-1'), `${who} audited`);
		assert.equal(world.activities.get('ACT-1')!.title, 'Open Day', `${who} changed nothing`);
	}
});

test('the permission and the account state are read on every request: removing them refuses the very next call', async () => {
	const call = async () => (await fetch(`${base}/manager/activities`, { headers: { Authorization: token('M1') } })).status;
	assert.equal(await call(), 200);
	const saved = access.accounts.M1!.permissions;
	access.accounts.M1!.permissions = [];
	assert.equal(await call(), 403, 'permission removed');
	access.accounts.M1!.permissions = saved;
	assert.equal(await call(), 200);
	access.accounts.M1!.isActive = false;
	assert.equal(await call(), 403, 'account disabled');
	access.accounts.M1!.isActive = true;
	assert.equal(await call(), 200);
});

test('coverage: every operation of every Manager*Route.ts router is in the matrix', () => {
	const prefixes: Record<string, string> = {
		'ManagerActivitiesRoute.ts': '/manager/activities',
		'ManagerAttendanceRoute.ts': '/manager',
		'ManagerParticipationReviewRoute.ts': '/manager',
		'ManagerAnnouncementsRoute.ts': '/manager/activities/:activityId/announcements',
		'ManagerAttachmentsRoute.ts': '/manager/activities/:activityId/attachments',
		'AdminOrganizationMembersRoute.ts': '/admin/organizations',
		'ManagerLookupsRoute.ts': '/manager',
		'ManagerImportRoute.ts': '/manager/imports',
		'ManagerReportsRoute.ts': '/manager/reports',
		'ManagerExportRoute.ts': '/manager/reports',
		'ActivityPublicRoute.ts': '/activities',
		'ManagerTrainingSectionsRoute.ts': '/manager/training-sections'
	};
	const lookupPaths: Record<string, string> = { createManagerOrganizationsRoute: '/organizations', createManagerFacultiesRoute: '/faculties', createManagerCategoriesRoute: '/categories', createManagerSemestersRoute: '/semesters' };
	const routesDir = new URL('../../src/routes/', import.meta.url);
	const found = new Set<string>();
	for (const file of readdirSync(routesDir).filter(f => /^(Manager.*Route|ActivityPublicRoute|AdminOrganizationMembersRoute)\.ts$/.test(f))) {
		const prefix = prefixes[file];
		assert.ok(prefix !== undefined, `${file} has a mount prefix in this test`);
		const source = readFileSync(new URL(file, routesDir), 'utf8');
		const factories = source.split(/export function /).slice(1);
		for (const factory of factories) {
			const name = /^(\w+)\(/.exec(factory)![1]!;
			const lookupBase = lookupPaths[name] ?? '';
			for (const m of factory.matchAll(/router\.all\(\s*'([^']+)',\s*(?:privateFunction7Response,\s*)?access\.method\(\[([^\]]+)\]\)/g)) {
				const methods = [...m[2]!.matchAll(/HTTPMethod\.(\w+)|'([A-Z]+)'/g)].map(x => x[1] ?? x[2]);
				const path = (prefix + lookupBase + (m[1] === '/' ? '' : m[1])).replace(/:(\w+)/g, '{$1}');
				for (const method of methods) found.add(`${method} ${path}`);
			}
		}
	}
	assert.ok(found.size >= 25, `found ${found.size} operations`);
	const tested = new Set(OPS.map(o => o.key));
	const missing = [...found].filter(k => !tested.has(k));
	assert.deepEqual(missing, [], 'add every new operation to the matrix');
});

test('the two manager permissions are separate: reports need activity.reports.view (not activity.manage, not reports.view), writes need activity.manage', async () => {
	const status = async (path: string) => (await fetch(base + path, { headers: { Authorization: token('M1') } })).status;
	const report = '/manager/reports/activities?scope=department&organizationId=1&from=2026-12-01&to=2026-12-31';
	const saved = access.accounts.M1!.permissions;
	try {
		for (const [held, reports, activities] of [
			[['activity.manage'], 403, 200],
			[['reports.view'], 403, 403],
			[['activity.reports.view'], 200, 403],
			[['activity.manage', 'activity.reports.view'], 200, 200]
		] as const) {
			access.accounts.M1!.permissions = [...held];
			assert.equal(await status(report), reports, `${held.join('+')} on reports`);
			assert.equal(await status('/manager/activities'), activities, `${held.join('+')} on activities`);
		}
	} finally { access.accounts.M1!.permissions = saved; }
});

test('the AI section suggestions need both activity.manage and ai.chat.manager_tools (spec 010 FR-002)', async () => {
	const status = async () => (await fetch(`${base}/manager/training-sections/suggestions`, {
		method: 'POST', headers: { Authorization: token('M1'), 'Content-Type': 'application/json' }, body: JSON.stringify({ description: 'short' })
	})).status;
	const saved = access.accounts.M1!.permissions;
	try {
		for (const [held, want] of [
			[['activity.manage'], 403],
			[['ai.chat.manager_tools'], 403],
			[['activity.manage', 'ai.chat.manager_tools'], 400] // allowed, then refused by validation before any AI call
		] as const) {
			access.accounts.M1!.permissions = [...held];
			assert.equal(await status(), want, held.join('+'));
		}
	} finally {
		access.accounts.M1!.permissions = saved;
	}
});
