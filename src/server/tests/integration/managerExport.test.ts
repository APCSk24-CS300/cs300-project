import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'manager-export-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, ManagerReportFake } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract, assertFileResponse } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof ManagerWorld>;
let reports: InstanceType<typeof ManagerReportFake>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'manager-export-test-secret')}` });

const DEPT = 'scope=department&organizationId=1&from=2026-12-01&to=2026-12-31';
const AREAS = ['activities', 'registrations', 'training-scores'];

async function file(path: string, sub: string | null) {
	const res = await fetch(base + path, { headers: sub ? auth(sub) : {} });
	const bytes = new Uint8Array(await res.arrayBuffer());
	return { res, bytes };
}
const json = (bytes: Uint8Array) => JSON.parse(Buffer.from(bytes).toString('utf8'));
const csvLines = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8').replace(/^﻿/, '').trimEnd().split('\r\n');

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

test('every area exports as CSV and as PDF with the download headers (no-store, attachment, nosniff)', async () => {
	for (const area of AREAS) {
		const csv = await file(`/manager/reports/${area}/export?${DEPT}&format=csv`, 'M1');
		assertFileResponse(csv.res, csv.bytes, 'csv');
		assert.match(csv.res.headers.get('content-disposition') ?? '', new RegExp(`filename="activity-report-${area}-department-2026-12-01_2026-12-31.csv"`));
		const pdf = await file(`/manager/reports/${area}/export?${DEPT}&format=pdf`, 'M1');
		assertFileResponse(pdf.res, pdf.bytes, 'pdf');
		assert.match(pdf.res.headers.get('content-disposition') ?? '', /\.pdf"$/);
		assert.ok(pdf.bytes.length > 1000);
	}
});

test('the registrations CSV has English headers, one row per activity and a TOTAL row equal to the screen', async () => {
	const screen = (await (await fetch(`${base}/manager/reports/registrations?${DEPT}`, { headers: auth('M1') })).json() as any).data;
	const lines = csvLines((await file(`/manager/reports/registrations/export?${DEPT}&format=csv`, 'M1')).bytes);
	assert.equal(lines[0], 'activity_id,title,confirmed,waitlisted,cancelled,attended,absent,verified_participation');
	assert.equal(lines.length, 1 + screen.breakdown.length + 1);
	const total = lines[lines.length - 1]!.split(',');
	assert.deepEqual(total.slice(0, 1).concat(total.slice(2)), ['TOTAL', String(screen.registrations.confirmed), String(screen.registrations.waitlisted), String(screen.registrations.cancelled), String(screen.participation.verified === 0 ? 0 : screen.attendance.attended), String(screen.attendance.absent), String(screen.participation.verified)]);
});

test('the activities and training-score CSVs match the screen too', async () => {
	const activities = csvLines((await file(`/manager/reports/activities/export?${DEPT}&format=csv`, 'M1')).bytes);
	assert.equal(activities[0], 'activity_id,title,status');
	assert.equal(activities.length, 1 + 7 + 1, 'the faculty report includes the club below it (D-055)');
	assert.equal(activities[activities.length - 1], 'TOTAL,"7 activities, 7 sessions",');
	const scores = csvLines((await file(`/manager/reports/training-scores/export?${DEPT}&format=csv`, 'M1')).bytes);
	assert.deepEqual(scores, ['band,students','0-49,0','50-64,0','65-79,0','80-89,1','90-100,0',
		'Incomplete evidence,0','Unavailable,0','No records,2','Not assessed,0','Confirmed zero (within scored),0','TOTAL,3']);
});

test('Vietnamese text survives, and a cell that would be a formula is written as text', async () => {
	world.activities.get('ACT-2')!.title = 'Hội thảo Kỹ năng mềm';
	world.activities.get('ACT-1')!.title = '=HYPERLINK("http://example.invalid","click")';
	const text = Buffer.from((await file(`/manager/reports/activities/export?${DEPT}&format=csv`, 'M1')).bytes).toString('utf8');
	assert.ok(text.includes('Hội thảo Kỹ năng mềm'));
	assert.ok(text.includes(`"'=HYPERLINK(""http://example.invalid"",""click"")"`), 'prefixed with an apostrophe and quoted');
	assert.ok(!/(^|,)=HYPERLINK/m.test(text));
});

test('an empty period exports an empty table with a zero total, not an error', async () => {
	const q = 'scope=department&organizationId=1&from=2025-01-01&to=2025-01-31';
	const lines = csvLines((await file(`/manager/reports/registrations/export?${q}&format=csv`, 'M1')).bytes);
	assert.deepEqual(lines, ['activity_id,title,confirmed,waitlisted,cancelled,attended,absent,verified_participation', 'TOTAL,,0,0,0,0,0,0']);
	const pdf = await file(`/manager/reports/registrations/export?${q}&format=pdf`, 'M1');
	assertFileResponse(pdf.res, pdf.bytes, 'pdf');
});

test('the same permission and scope checks as the screen: 401, 403, 404 and bad requests are JSON errors, never a file', async () => {
	const bad = async (path: string, sub: string | null, status: number, code?: string) => {
		const { res, bytes } = await file(path, sub);
		assert.equal(res.status, status, path);
		assert.match(res.headers.get('content-type') ?? '', /application\/json/);
		const body = json(bytes);
		assertMatchesContract('GET', path, status, body);
		if (code) assert.equal(body.code, code);
	};
	await bad(`/manager/reports/activities/export?${DEPT}&format=csv`, null, 401);
	await bad(`/manager/reports/activities/export?${DEPT}&format=csv`, 'S1', 403, 'FORBIDDEN');
	await bad(`/manager/reports/activities/export?${DEPT}&format=pdf`, 'ADMIN', 403);
	await bad('/manager/reports/activities/export?scope=department&organizationId=2&from=2026-12-01&to=2026-12-31&format=csv', 'M1', 403);
	await bad(`/manager/reports/registrations/export?${DEPT}&format=csv`, 'M3', 403);
	await bad('/manager/reports/registrations/export?scope=activity&activityId=ACT-1&from=2026-12-01&to=2026-12-31&format=pdf', 'M4', 404);
	await bad(`/manager/reports/activities/export?${DEPT}`, 'M1', 400, 'VALIDATION_FAILED');
	await bad(`/manager/reports/activities/export?${DEPT}&format=docx`, 'M1', 400);
	await bad('/manager/reports/activities/export?scope=department&organizationId=1&from=2026-12-31&to=2026-12-01&format=csv', 'M1', 400);
});

test('a failed query is an error with no file, in both formats, and never stale data (UC-20 A7)', async () => {
	const ok = await file(`/manager/reports/registrations/export?${DEPT}&format=csv`, 'M1');
	assert.equal(ok.res.status, 200);
	reports.fail = true;
	for (const format of ['csv', 'pdf']) {
		const { res, bytes } = await file(`/manager/reports/registrations/export?${DEPT}&format=${format}`, 'M1');
		assert.equal(res.status, 503, format);
		assert.match(res.headers.get('content-type') ?? '', /application\/json/);
		assert.ok(!res.headers.get('content-disposition'));
		const body = json(bytes);
		assert.equal(body.code, 'EXPORT_FAILED');
		assertMatchesContract('GET', `/manager/reports/registrations/export?${DEPT}&format=${format}`, 503, body);
	}
	reports.fail = false;
	assert.equal((await file(`/manager/reports/registrations/export?${DEPT}&format=csv`, 'M1')).res.status, 200);
});

test('an export changes nothing and writes no audit entry', async () => {
	const before = JSON.stringify([...world.activities.values()]) + JSON.stringify(world.registrations);
	const auditBefore = world.audit.length;
	for (const area of AREAS) for (const format of ['csv', 'pdf']) await file(`/manager/reports/${area}/export?${DEPT}&format=${format}`, 'M1');
	assert.equal(JSON.stringify([...world.activities.values()]) + JSON.stringify(world.registrations), before);
	assert.equal(world.audit.length, auditBefore);
});

// Phase 12 (T130): the exports under the organization-tree scope (D-055), and the PDF read back and compared with the screen (SC-011).
const { pdfSquashed } = await import('../helpers/pdfText.ts');
const squash = (cells: string[]) => cells.join('').replace(/\s+/g, '');
/** The rows of a CSV with no quoted commas in the cells compared here. */
const cellsOf = (line: string) => (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map(c => c.replace(/,$/, '').replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"'));

async function bothFormats(sub: string, organizationId: string, area: string) {
	const q = `scope=department&organizationId=${organizationId}&from=2026-12-01&to=2026-12-31`;
	const screenRes = await fetch(`${base}/manager/reports/${area}?${q}`, { headers: auth(sub) });
	assert.equal(screenRes.status, 200, `${sub} ${area} screen`);
	const screen = (await screenRes.json() as any).data;
	const csv = csvLines((await file(`/manager/reports/${area}/export?${q}&format=csv`, sub)).bytes);
	const pdf = Buffer.from((await file(`/manager/reports/${area}/export?${q}&format=pdf`, sub)).bytes);
	return { screen, csv, pdf };
}

test('a faculty manager exports the faculty with its clubs and nothing outside it; the office exports everything', async () => {
	const faculty = await bothFormats('MF', '1', 'activities');
	const idsOf = (lines: string[]) => lines.slice(1, -1).map(l => cellsOf(l)[0]!).sort();
	assert.deepEqual(idsOf(faculty.csv), faculty.screen.breakdown.map((b: any) => b.activityId).sort());
	assert.ok(idsOf(faculty.csv).includes('ACT-CLUBA'), "the faculty's club");
	for (const outside of ['ACT-CLUBB', 'ACT-FACB', 'ACT-OTHER']) assert.ok(!idsOf(faculty.csv).includes(outside), outside);
	const office = await bothFormats('MO', '10', 'activities');
	for (const id of ['ACT-1', 'ACT-CLUBA', 'ACT-CLUBB', 'ACT-FACB', 'ACT-OTHER']) assert.ok(idsOf(office.csv).includes(id), id);
	assert.deepEqual(idsOf(office.csv), office.screen.breakdown.map((b: any) => b.activityId).sort());
	assert.ok(office.screen.totals.activities > faculty.screen.totals.activities);
	assert.ok(pdfSquashed(office.pdf).includes('ACT-CLUBB'));
	assert.ok(!pdfSquashed(faculty.pdf).includes('ACT-CLUBB'));
});

test('for every area and for a faculty and an office manager, the CSV and the PDF carry the same rows and totals as the screen (SC-011)', async () => {
	for (const [sub, org] of [['MF', '1'], ['MO', '10']] as const) {
		for (const area of AREAS) {
			const { screen, csv, pdf } = await bothFormats(sub, org, area);
			const text = pdfSquashed(pdf);
			const rows = csv.slice(1).map(cellsOf);
			for (const row of rows) assert.ok(text.includes(squash(row)), `${sub} ${area}: the PDF lacks the row ${row.join(' | ')}`);
			const total = rows[rows.length - 1]!;
			if (area === 'activities') {
				assert.equal(total[1], `${screen.totals.activities} activities, ${screen.totals.sessions} sessions`);
				assert.equal(rows.length - 1, screen.breakdown.length);
			} else if (area === 'registrations') {
				assert.deepEqual(total.slice(2, 5), [screen.registrations.confirmed, screen.registrations.waitlisted, screen.registrations.cancelled].map(String));
				assert.deepEqual(total.slice(6, 8), [screen.attendance.absent, screen.participation.verified].map(String));
			} else {
				const { scored,confirmedZero,incomplete,unavailable,noRecords,notAssessed } = screen.coverage;
				assert.deepEqual(rows.slice(0,-1).map(row => row.slice(0,2)),[
					...screen.distribution.map((d: any) => [d.band,String(d.students)]),
					['Incomplete evidence',String(incomplete)],['Unavailable',String(unavailable)],
					['No records',String(noRecords)],['Not assessed',String(notAssessed)],['Confirmed zero (within scored)',String(confirmedZero)],
				]);
				assert.equal(total[1],String(scored+incomplete+unavailable+noRecords+notAssessed));
			}
		}
	}
});
