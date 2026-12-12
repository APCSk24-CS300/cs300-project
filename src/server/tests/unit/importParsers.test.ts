import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseUpload } from '../../src/services/import/parsers.ts';

const limits = { maxBytes: 2_097_152, maxRows: 5000, maxColumns: 20 };
const sample = (name: string) => readFileSync(new URL(`../../../specs/006-system-admin/samples/${name}`, import.meta.url));

test('a CSV file becomes records with lowercase trimmed header names', async () => {
	const r = await parseUpload('users-valid.csv', sample('users-valid.csv'), limits);
	assert.equal(r.kind, 'ok');
	if (r.kind !== 'ok') return;
	assert.deepEqual(r.headers, ['email', 'fullname', 'role', 'studentnumber', 'facultyid', 'phonenumber']);
	assert.equal(r.records.length, 3);
	assert.equal(r.records[0].email, 'import.student1@example.com');
	assert.equal(r.records[2].studentnumber, '');
});

test('an XLSX workbook is read from its first sheet', async () => {
	const r = await parseUpload('user-role.xlsx', sample('user-role.xlsx'), limits);
	assert.equal(r.kind, 'ok');
	if (r.kind !== 'ok') return;
	assert.deepEqual(r.headers, ['email', 'role']);
	assert.equal(r.records.length, 4);
	assert.deepEqual(r.records[1], { email: 'student2@example.com', role: 'manager' });
});

test('unsupported, wrong or unreadable files are rejected with a reason', async () => {
	assert.equal((await parseUpload('not-a-table.pdf', sample('not-a-table.pdf'), limits)).kind, 'unsupported');
	assert.equal((await parseUpload('empty.csv', Buffer.alloc(0), limits)).kind, 'unsupported');
	const fakeXlsx = await parseUpload('data.xlsx', Buffer.from('this is plain text, not a zip'), limits);
	assert.equal(fakeXlsx.kind, 'unsupported');
	const binaryCsv = await parseUpload('data.csv', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01, 0x02]), limits);
	assert.equal(binaryCsv.kind, 'unsupported');
	const brokenXlsx = await parseUpload('data.xlsx', Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('garbage')]), limits);
	assert.equal(brokenXlsx.kind, 'unsupported');
});

test('size, row and column limits are enforced', async () => {
	const rows = 'email,role\n' + Array.from({ length: 6 }, (_, i) => `u${i}@example.com,student`).join('\n');
	assert.equal((await parseUpload('a.csv', Buffer.from(rows), { ...limits, maxRows: 5 })).kind, 'unsupported');
	assert.equal((await parseUpload('a.csv', Buffer.from(rows), { ...limits, maxRows: 6 })).kind, 'ok');
	assert.equal((await parseUpload('a.csv', Buffer.from(rows), { ...limits, maxBytes: 10 })).kind, 'unsupported');
	assert.equal((await parseUpload('a.csv', Buffer.from('a,b,c\n1,2,3'), { ...limits, maxColumns: 2 })).kind, 'unsupported');
});

test('blank lines are skipped, a BOM is ignored, quoted commas stay in one cell, ragged rows are rejected', async () => {
	const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Email,FullName\n\n"a@b.c","Nguyen, Van An"\n')]);
	const r = await parseUpload('x.csv', bom, limits);
	assert.equal(r.kind, 'ok');
	if (r.kind === 'ok') assert.deepEqual(r.records, [{ email: 'a@b.c', fullname: 'Nguyen, Van An' }]);
	assert.equal((await parseUpload('x.csv', Buffer.from('a,b\n1,2,3\n'), limits)).kind, 'unsupported');
});

test('spreadsheet formulas are never evaluated: a cell that starts with = stays text', async () => {
	const r = await parseUpload('x.csv', Buffer.from('email,role\n=SUM(A1;B1),student\n'), limits);
	assert.equal(r.kind, 'ok');
	if (r.kind === 'ok') assert.equal(r.records[0].email, '=SUM(A1;B1)');
});
