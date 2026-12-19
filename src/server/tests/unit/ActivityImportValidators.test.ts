import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateActivityRows, ACTIVITY_COLUMNS } from '../../src/services/import/validators/activities.ts';
import { parseUpload } from '../../src/services/import/parsers.ts';

// The vectors and the expected results are shared with the client suites (D-021).
const SAMPLES = new URL('../../../specs/007-activity-management/samples/', import.meta.url);
const fixtures = JSON.parse(readFileSync(new URL('rule-cases.json', SAMPLES), 'utf8'));
const csv = readFileSync(new URL('import-vectors.csv', SAMPLES));
const vec = fixtures.importVectors;

const lookups = {
	memberOrganizationIds: vec.memberOrganizationIds as string[], organizationIds: ['1', '2'], categoryIds: vec.knownCategoryIds as string[], facultyIds: ['SEED-FAC-IT', 'SEED-FAC-MCS'],
	semesters: fixtures.semesters.map((s: any) => ({ id: s.id, startsAt: s.startsAt }))
};
const limits = { maxBytes: 2_097_152, maxRows: 5000, maxColumns: 20 };

async function rowsOf() {
	const parsed = await parseUpload('import-vectors.csv', csv, limits);
	assert.equal(parsed.kind, 'ok');
	return validateActivityRows((parsed as any).records, lookups);
}

test('the shared vectors file has exactly the 20 template columns', async () => {
	const parsed = await parseUpload('import-vectors.csv', csv, limits);
	assert.deepEqual((parsed as any).headers, ACTIVITY_COLUMNS.map(c => c.toLowerCase()));
});

test('every row of the shared vectors gets the expected result and error codes', async () => {
	const rows = await rowsOf();
	assert.equal(rows.length, vec.expectations.length);
	for (const want of vec.expectations) {
		const got = rows[want.row - 1]!;
		assert.equal(got.rowNumber, want.row);
		assert.equal(got.status, want.status, `row ${want.row}`);
		const codes = got.errors.map(e => `${e.field}:${e.code}`).sort();
		assert.deepEqual(codes, (want.errors ?? []).map((e: any) => `${e.field}:${e.code}`).sort(), `row ${want.row}`);
	}
});

test('valid rows keep Vietnamese text, unlimited capacity, a quoted comma, and a calculated deadline', async () => {
	const rows = await rowsOf();
	assert.equal(rows[1]!.proposedValues.title, 'Hội thảo Kỹ năng mềm');
	assert.equal(rows[1]!.proposedValues.capacity, null);
	assert.equal(rows[2]!.proposedValues.title, 'Seminar, part 1');
	assert.equal(Date.parse(rows[0]!.proposedValues.cancellationDeadline as string), Date.parse('2026-12-12T09:00:00+07:00'));
	assert.deepEqual((rows[0]!.proposedValues.eligibility as any).enrollmentYears, [2024, 2025]);
});

test('typed dates without an offset are read as Vietnam time', async () => {
	const rows = await rowsOf();
	assert.equal(rows[0]!.proposedValues.registrationOpensAt, '2026-12-01T01:00:00.000Z');
});

test('column problems: a bad date, a bad number, a bad list, a bad flag and a missing access mode each name their column', () => {
	const bad = validateActivityRows([{ title: 'T', organizationid: '1', sessionstartsat: 'tomorrow', sessionendsat: '2026-12-20 10:00', accessmode: '', capacity: 'many', eligibleenrollmentyears: '24', waitlistenabled: 'maybe' }], lookups);
	const fields = bad[0]!.errors.map(e => `${e.field}:${e.code}`).sort();
	assert.deepEqual(fields, ['accessMode:REQUIRED', 'capacity:INVALID_VALUE', 'eligibleEnrollmentYears:INVALID_VALUE', 'sessionStartsAt:INVALID_VALUE', 'waitlistEnabled:INVALID_VALUE']);
});

test('an unknown organization, semester or faculty has its own code; a row without a session is a valid draft', () => {
	const rows = validateActivityRows([
		{ title: 'A', organizationid: '99', semesterid: '77', eligiblefacultyids: 'NOPE' },
		{ title: 'No session', organizationid: '1' }
	], lookups);
	assert.deepEqual(rows[0]!.errors.map(e => `${e.field}:${e.code}`).sort(), ['eligibleFacultyIds:INVALID_VALUE', 'organizationId:UNKNOWN_ORGANIZATION', 'semesterId:UNKNOWN_SEMESTER']);
	assert.equal(rows[1]!.status, 'valid');
});

test('rows use the same rules as a manual create: a minimum above the number of sessions is refused', () => {
	const rows = validateActivityRows([{ title: 'T', organizationid: '1', sessionstartsat: '2026-12-20 09:00', sessionendsat: '2026-12-20 10:00', accessmode: 'offline', location: 'x', minattendedsessions: '3' }], lookups);
	assert.deepEqual(rows[0]!.errors.map(e => `${e.field}:${e.code}`), ['minAttendedSessions:RULE_VIOLATION']);
});
