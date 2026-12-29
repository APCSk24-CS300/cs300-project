import assert from 'node:assert/strict';
import { test } from 'node:test';
import { semesterReferenceAcademicYear } from '../../src/helper/semesterReference.ts';

test('regular conduct semester labels use the canonical code, not the start month', () => {
	assert.equal(semesterReferenceAcademicYear('12027', '2026-05-29'), '2027-2028');
	assert.equal(semesterReferenceAcademicYear('22027', '2026-08-22'), '2027-2028');
	assert.equal(semesterReferenceAcademicYear('32027', '2026-12-15'), '2027-2028');
	assert.equal(semesterReferenceAcademicYear(' 12020 ', '2020-09-01'), '2020-2021');
});

test('legacy quarter rows retain the former August academic-year boundary', () => {
	assert.equal(semesterReferenceAcademicYear('Q32026', '2026-09-01'), '2026-2027');
	assert.equal(semesterReferenceAcademicYear('Q12627', '2026-09-01'), '2026-2027');
	assert.equal(semesterReferenceAcademicYear('Q22627', '2027-01-01'), '2026-2027');
	assert.equal(semesterReferenceAcademicYear('Q22027', '2027-07-31'), '2026-2027');
	assert.equal(semesterReferenceAcademicYear('Q32027', '2027-08-01'), '2027-2028');
});
