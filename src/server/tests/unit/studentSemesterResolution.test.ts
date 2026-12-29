import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pool, PoolClient } from 'pg';
import { ReferenceDataRepository } from '../../src/repositories/ReferenceDataRepository.ts';
import { currentStudentSemester, ownSemesterReferences } from '../../src/services/StudentScoreSemesterService.ts';
import type { ResolutionData } from '../../src/services/referenceCalendar.ts';

const day = '2026-12-25';
function calendars(): ResolutionData {
	const year = { code: '2026-2027', startDate: '2026-09-01', endDate: '2027-08-31' };
	return {
		years: [year],
		calendars: ['1','2','3'].map(calendarId => ({
			calendarId, code: calendarId, academicYearCode: year.code, isActive: true,
			terms: [{ termId: calendarId, code: 'HK1', order: 1, type: 'regular', conductEvaluated: true,
				startDate: year.startDate, endDate: '2027-01-31', endDateConfirmed: true }]
		})),
		mappings: [
			{ programId: '1', facultyId: null, calendarId: '1', academicYearCode: year.code },
			{ programId: '1', facultyId: 'IT', calendarId: '2', academicYearCode: year.code },
			{ programId: '2', facultyId: null, calendarId: '3', academicYearCode: year.code }
		]
	};
}

function reader(program: string | null, faculty: string | null, ids: number[], history: number[] = []) {
	const rows = [...ids.map(id => ({ program_id: program, faculty_id: faculty, term_id: id as number | null,
		semester_id: id * 10, pinned: id === 4 })), ...history.map(id => ({ program_id: program,
		faculty_id: faculty, term_id: null, semester_id: id, pinned: false }))];
	return {
		release() {},
		async query(sql: string, params: unknown[]) {
			if (sql.includes('student_semester_references')) {
				assert.deepEqual(params, ['me']);
				return { rows };
			}
			if (sql.includes('FROM "Semester"')) {
				assert.deepEqual(params, [['40', ...history.map(String).filter(id => id !== '40'), '20']]);
				return { rows: [{ semesterId: '40', code: '12023', startsOn: '2023-09-01', endsOn: '2024-01-31' },
					...history.filter(id => id !== 40).map(id => ({ semesterId: String(id), code: '22023', startsOn: '2024-02-01', endsOn: '2024-06-30' }))] };
			}
			assert.match(sql, /^(BEGIN|SET TRANSACTION|COMMIT|ROLLBACK)/);
			return { rows: [] };
		}
	} as unknown as PoolClient;
}

test('current requires one dated student term and a stored mapping, not lifecycle certification', async t => {
	const data = calendars();
	t.mock.method(ReferenceDataRepository, 'readResolutionData', async () => data);
	const current = (client: PoolClient) => currentStudentSemester(client, 'me', day);
	assert.equal(await current(reader('1','IT',[1,2,3])), '20');
	assert.equal(await current(reader('1','other',[1,2,3])), '10');
	assert.equal(await current(reader('2','IT',[1,2,3])), '30');
	assert.equal(await current(reader('1','IT',[1,4])), null);
	assert.equal(await current(reader(null,null,[4])), null);
	const calendar = data.calendars[1];
	calendar.terms.push({ ...calendar.terms[0], termId:'9', code:'HK2', order:2 });
	assert.equal(await current(reader('1','IT',[2])), null);
	calendar.terms.pop();
	calendar.terms[0].endDateConfirmed = false;
	assert.equal(await current(reader('1','IT',[2])), '20');
	assert.equal(await current(reader('1','IT',[],[20])), null);
	calendar.terms[0].endDate = null;
	assert.equal(await current(reader('1','IT',[2])), null);
});

test('references combine the selected calendar and historical pins before presentation', async t => {
	t.mock.method(ReferenceDataRepository, 'readResolutionData', async () => calendars());
	const pool = { connect: async () => reader('1','IT',[1,2,3,4]) } as unknown as Pool;
	const result = await ownSemesterReferences(pool, 'me', '2023-2024');
	assert.deepEqual(result.items.map(item => item.semesterId), ['40']);
});

test('owned history without a Term is retained, deduplicated and never establishes current', async t => {
	t.mock.method(ReferenceDataRepository, 'readResolutionData', async () => calendars());
	const pool = { connect: async () => reader('1','IT',[2,4],[40,50]) } as unknown as Pool;
	const result = await ownSemesterReferences(pool, 'me', '2023-2024');
	assert.deepEqual(result.items.map(item => item.semesterId), ['40','50']);
});
