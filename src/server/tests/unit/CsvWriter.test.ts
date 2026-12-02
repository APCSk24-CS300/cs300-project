import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOM, csvCell, toCsv } from '../../src/services/export/csvWriter.ts';

test('the file starts with a UTF-8 byte order mark and uses CRLF', () => {
	const bytes = toCsv(['a', 'b'], [[1, 'x']]);
	assert.deepEqual([...bytes.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);
	assert.equal(bytes.toString('utf8'), `${BOM}a,b\r\n1,x\r\n`);
});

test('fields with a comma, quote or newline are quoted and inner quotes doubled', () => {
	assert.equal(csvCell('Seminar, part 1'), '"Seminar, part 1"');
	assert.equal(csvCell('say "hi"'), '"say ""hi"""');
	assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
	assert.equal(csvCell('plain'), 'plain');
});

test('a text cell that starts with = + - or @ is written as text, numbers stay numbers', () => {
	for (const t of ['=SUM(A1)', '+1', '-1', '@cmd', '\tTab']) assert.ok(csvCell(t).startsWith("'") || csvCell(t).startsWith('"\''), t);
	assert.equal(csvCell(-5), '-5');
	assert.equal(csvCell(0), '0');
});

test('null, booleans and dates', () => {
	assert.equal(csvCell(null), '');
	assert.equal(csvCell(undefined), '');
	assert.equal(csvCell(true), 'true');
	assert.equal(csvCell(new Date('2026-12-01T01:00:00Z')), '2026-12-01T01:00:00.000Z');
});

test('Vietnamese text round-trips and a TOTAL row is last', () => {
	const bytes = toCsv(['title', 'confirmed'], [['Hội thảo Kỹ năng mềm', 3]], ['TOTAL', 3]);
	const text = bytes.toString('utf8');
	assert.ok(text.includes('Hội thảo Kỹ năng mềm'));
	assert.ok(text.trimEnd().endsWith('TOTAL,3'));
});
