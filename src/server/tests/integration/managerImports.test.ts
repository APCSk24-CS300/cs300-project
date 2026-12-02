import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'manager-imports-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, ManagerImportFake } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract, assertFileResponse } = await import('../helpers/openapiContract.ts');

const SAMPLES = new URL('../../../specs/007-activity-management/samples/', import.meta.url);
const vectors = readFileSync(new URL('import-vectors.csv', SAMPLES));

let world: InstanceType<typeof ManagerWorld>;
let imports: InstanceType<typeof ManagerImportFake>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'manager-imports-test-secret')}` });
const UNDOCUMENTED = [405, 503];

async function finish(method: string, path: string, res: Response) {
	const body = await res.json() as any;
	if (!UNDOCUMENTED.includes(res.status)) assertMatchesContract(method, path, res.status, body);
	return { status: res.status, body };
}

async function upload(sub: string | null, resource: string | null, file: { name: string, data: Buffer | Uint8Array } | null) {
	const form = new FormData();
	if (resource !== null) form.append('resource', resource);
	if (file) form.append('file', new Blob([new Uint8Array(file.data)]), file.name);
	return finish('POST', '/manager/imports', await fetch(`${base}/manager/imports`, { method: 'POST', headers: sub ? auth(sub) : {}, body: form }));
}
const call = async (method: string, path: string, sub: string) => finish(method, path, await fetch(base + path, { method, headers: auth(sub) }));

before(() => { console.error = () => {}; });
beforeEach(() => {
	world = ManagerWorld.default();
	imports = new ManagerImportFake(world);
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, managerImportStore: imports, quiet: true });
	server?.close();
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

test('upload: every row is validated with a reason per rejected row and nothing is created', async () => {
	const before = world.activities.size;
	const out = await upload('M1', 'activities', { name: 'import-vectors.csv', data: vectors });
	assert.equal(out.status, 201);
	assert.equal(out.body.data.status, 'validated');
	assert.deepEqual([out.body.data.totalRows, out.body.data.validRows, out.body.data.invalidRows], [8, 3, 5]);
	const reasons = out.body.data.rows.filter((r: any) => r.status === 'invalid').map((r: any) => `${r.rowNumber}:${r.errors[0].code}`);
	assert.deepEqual(reasons, ['4:UNKNOWN_CATEGORY', '5:ORGANIZATION_NOT_ALLOWED', '6:INVALID_RANGE', '7:REQUIRED', '8:DUPLICATE_ROW']);
	assert.equal(world.activities.size, before, 'nothing created before confirm');
});

test('confirm: only the valid rows become drafts, linked to the importer, one audit entry each; the rejected rows are not created', async () => {
	const session = (await upload('M1', 'activities', { name: 'import-vectors.csv', data: vectors })).body.data;
	const before = world.activities.size;
	const done = await call('POST', `/manager/imports/${session.id}/confirm`, 'M1');
	assert.equal(done.status, 200);
	assert.equal(done.body.data.status, 'confirmed');
	assert.deepEqual(done.body.data.result, { created: 3, skipped: 5 });
	assert.equal(world.activities.size, before + 3);
	const created = [...world.activities.values()].filter(a => a.status === 'draft' && a.version === 1 && a.createdAt >= '2026-12-01T00:00:00.000Z' && a.activityId.startsWith('ACT-NEW-'));
	assert.equal(created.length, 3);
	assert.ok(created.every(a => world.links.has(`M1|${a.activityId}`)), 'linked in ActivityManage');
	assert.equal(world.audit.filter(a => a.action === 'activity.import_create' && a.actorUserId === 'M1').length, 3);
	assert.ok(created.some(a => a.title === 'Hội thảo Kỹ năng mềm' && a.capacity === null));
	assert.ok(created.every(a => a.cancellationDeadline !== null), 'deadline calculated');
	assert.ok(created.some(a => a.description) && created.filter(a => a.description).every(a => a.descriptionDoc?.type === 'doc' && a.descriptionDoc.content.length === a.description!.split(String.fromCharCode(10)).length), 'the description column is stored as a document, one paragraph per line (D-046)');
});

test('confirm twice: the second one is refused and creates nothing', async () => {
	const session = (await upload('M1', 'activities', { name: 'import-vectors.csv', data: vectors })).body.data;
	await call('POST', `/manager/imports/${session.id}/confirm`, 'M1');
	const size = world.activities.size;
	const again = await call('POST', `/manager/imports/${session.id}/confirm`, 'M1');
	assert.equal(again.status, 409);
	assert.equal(again.body.code, 'ALREADY_CONFIRMED');
	assert.equal(world.activities.size, size);
});

test('all or nothing: when one draft fails, none of the file is created and the session stays reviewable', async () => {
	const session = (await upload('M1', 'activities', { name: 'import-vectors.csv', data: vectors })).body.data;
	const size = world.activities.size;
	const auditSize = world.audit.length;
	imports.failAt = 3;
	const out = await call('POST', `/manager/imports/${session.id}/confirm`, 'M1');
	assert.equal(out.status, 503);
	assert.equal(world.activities.size, size);
	assert.equal(world.audit.length, auditSize);
	imports.failAt = 0;
	assert.equal((await call('GET', `/manager/imports/${session.id}`, 'M1')).body.data.status, 'validated');
	assert.equal((await call('POST', `/manager/imports/${session.id}/confirm`, 'M1')).status, 200);
});

test('a session belongs to its creator: M2 (same department) gets 404 on read, confirm and cancel; the owner can do all three', async () => {
	const session = (await upload('M1', 'activities', { name: 'import-vectors.csv', data: vectors })).body.data;
	for (const [method, path] of [['GET', `/manager/imports/${session.id}`], ['POST', `/manager/imports/${session.id}/confirm`], ['DELETE', `/manager/imports/${session.id}`]]) {
		assert.equal((await call(method!, path!, 'M2')).status, 404, `${method} as M2`);
		assert.equal((await call(method!, path!, 'M3')).status, 404, `${method} as M3`);
	}
	assert.equal(world.activities.size, ManagerWorld.default().activities.size, 'M2 created nothing');
	assert.equal((await call('GET', `/manager/imports/${session.id}`, 'M1')).status, 200);
	assert.equal((await call('DELETE', `/manager/imports/${session.id}`, 'M1')).status, 200);
	const afterCancel = await call('POST', `/manager/imports/${session.id}/confirm`, 'M1');
	assert.equal(afterCancel.status, 409);
	assert.equal(afterCancel.body.code, 'IMPORT_EXPIRED');
	assert.equal((await call('GET', '/manager/imports/not-a-session', 'M1')).status, 404);
});

test('a confirmed session cannot be cancelled', async () => {
	const session = (await upload('M1', 'activities', { name: 'import-vectors.csv', data: vectors })).body.data;
	await call('POST', `/manager/imports/${session.id}/confirm`, 'M1');
	const out = await call('DELETE', `/manager/imports/${session.id}`, 'M1');
	assert.equal(out.status, 409);
	assert.equal(out.body.code, 'INVALID_STATE');
});

test('file problems are refused with a clear message: empty, wrong type, missing columns, wrong resource, no file', async () => {
	const empty = await upload('M1', 'activities', { name: 'x.csv', data: Buffer.alloc(0) });
	assert.deepEqual([empty.status, empty.body.code], [400, 'UNSUPPORTED_FILE']);
	assert.equal((await upload('M1', 'activities', { name: 'x.txt', data: Buffer.from('a,b\n1,2\n') })).status, 400);
	const missing = await upload('M1', 'activities', { name: 'x.csv', data: Buffer.from('name,when\nA,B\n') });
	assert.equal(missing.status, 400);
	assert.match(missing.body.message, /needs these columns: title, organizationid/);
	const wrong = await upload('M1', 'users', { name: 'import-vectors.csv', data: vectors });
	assert.deepEqual([wrong.status, wrong.body.code, wrong.body.errors[0].field], [400, 'VALIDATION_FAILED', 'resource']);
	assert.equal((await upload('M1', 'activities', null)).status, 400);
	assert.equal((await upload('M1', null, { name: 'import-vectors.csv', data: vectors })).status, 400);
});

test('an XLSX file is read like a CSV (the shared parser)', async () => {
	// a workbook with a bad signature is refused the same way the admin import refuses it
	const out = await upload('M1', 'activities', { name: 'x.xlsx', data: Buffer.from('not a workbook') });
	assert.equal(out.status, 400);
	assert.equal(out.body.code, 'UNSUPPORTED_FILE');
});

test('access: 401 without a token, 403 for a student and an administrator, and the template is a CSV with a byte order mark', async () => {
	assert.equal((await upload(null, 'activities', { name: 'import-vectors.csv', data: vectors })).status, 401);
	assert.equal((await upload('S1', 'activities', { name: 'import-vectors.csv', data: vectors })).status, 403);
	assert.equal((await upload('ADMIN', 'activities', { name: 'import-vectors.csv', data: vectors })).status, 403);
	assert.equal((await call('GET', '/manager/imports/templates/activities', 'ADMIN')).status, 403);
	const res = await fetch(`${base}/manager/imports/templates/activities`, { headers: auth('M1') });
	const bytes = new Uint8Array(await res.arrayBuffer());
	assertFileResponse(res, bytes, 'csv');
	const text = Buffer.from(bytes).toString('utf8').replace(/^﻿/, '');
	assert.equal(text.split('\r\n')[0], 'title,organizationId,categoryId,topic,semesterId,secondSemesterId,scoringSemesterId,registrationOpensAt,registrationClosesAt,capacity,waitlistEnabled,sessionStartsAt,sessionEndsAt,accessMode,location,accessLink,description,eligibleEnrollmentYears,eligibleFacultyIds,minAttendedSessions');
	assert.equal(text.trimEnd().split('\r\n').length, 2, 'header and one example row');
});

test('the template downloaded, filled with its own example, imports as a valid row', async () => {
	const res = await fetch(`${base}/manager/imports/templates/activities`, { headers: auth('M1') });
	const out = await upload('M1', 'activities', { name: 'activity-import-template.csv', data: Buffer.from(await res.arrayBuffer()) });
	assert.equal(out.status, 201);
	assert.deepEqual([out.body.data.validRows, out.body.data.invalidRows], [1, 0]);
});

// Phase 12 (T129): the import under the organization-tree scope (D-055). Faculty IT (1) holds IT Club (3); faculty B (4) and Club B (5) are outside.
const HEADER = 'title,organizationId,categoryId,topic,semesterId,secondSemesterId,scoringSemesterId,registrationOpensAt,registrationClosesAt,capacity,waitlistEnabled,sessionStartsAt,sessionEndsAt,accessMode,location,accessLink,description,eligibleEnrollmentYears,eligibleFacultyIds,minAttendedSessions';
const row = (title: string, organizationId: string, description = 'Imported') =>
	`${title},${organizationId},1,neither,20261,,20261,2026-12-01 08:00,2026-12-10 08:00,30,false,2026-12-15 09:00,2026-12-15 12:00,offline,Hall A,,"${description}",,,`;
const scopeFile = (rows: string[]) => ({ name: 'scope.csv', data: Buffer.from([HEADER, ...rows].join(String.fromCharCode(10)), 'utf8') });

test('scope of the import (D-055): a faculty manager imports for the faculty and its club, not for another faculty or its club; imported descriptions are documents', async () => {
	const two = ['Line one', 'Line two'].join(String.fromCharCode(10));
	const up = await upload('MF', 'activities', scopeFile([row('Faculty talk', '1'), row('Club night', '3', two), row('Other faculty', '4'), row('Other club', '5'), row('Unrelated club', '2')]));
	assert.equal(up.status, 201);
	assert.deepEqual(up.body.data.rows.map((r: any) => r.status), ['valid', 'valid', 'invalid', 'invalid', 'invalid']);
	for (const r of up.body.data.rows.slice(2)) assert.ok(r.errors.some((e: any) => e.code === 'ORGANIZATION_NOT_ALLOWED'), JSON.stringify(r.errors));
	const done = await call('POST', `/manager/imports/${up.body.data.id}/confirm`, 'MF');
	assert.deepEqual(done.body.data.result, { created: 2, skipped: 3 });
	const made = [...world.activities.values()].filter(a => ['Faculty talk', 'Club night', 'Other faculty', 'Other club', 'Unrelated club'].includes(a.title));
	assert.deepEqual(made.map(a => a.title).sort(), ['Club night', 'Faculty talk']);
	assert.ok(made.every(a => world.links.has(`MF|${a.activityId}`)));
	const club = made.find(a => a.title === 'Club night')!;
	assert.equal(club.descriptionDoc!.type, 'doc');
	assert.equal(club.descriptionDoc!.content.length, 2, 'one paragraph per line');
});

test('scope of the import: a club manager imports only for the club; the office manager for any organization', async () => {
	const rows = [row('Mine', '3'), row('The faculty above', '1'), row('Another club', '5')];
	const club = await upload('MC', 'activities', scopeFile(rows));
	assert.deepEqual(club.body.data.rows.map((r: any) => r.status), ['valid', 'invalid', 'invalid']);
	const office = await upload('MO', 'activities', scopeFile(rows));
	assert.deepEqual(office.body.data.rows.map((r: any) => r.status), ['valid', 'valid', 'valid']);
});

test('the scope is read again at confirm: a membership that ended after the review cannot create the drafts', async () => {
	const up = await upload('MF', 'activities', scopeFile([row('Late', '3')]));
	assert.equal(up.body.data.validRows, 1);
	world.members.find(m => m.userId === 'MF')!.ended = true;
	const size = world.activities.size;
	const out = await call('POST', `/manager/imports/${up.body.data.id}/confirm`, 'MF');
	assert.equal(out.status, 200);
	assert.deepEqual(out.body.data.result, { created: 0, skipped: 1 }, 'the row no longer applies, so it is skipped');
	assert.equal(world.activities.size, size);
});
