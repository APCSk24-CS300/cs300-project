import { withTransaction } from '../repositories/AdminAudit.ts';
import { ReferenceDataRepository } from '../repositories/ReferenceDataRepository.ts';
import { calendarFor, termsAt, vnDay } from './referenceCalendar.ts';
import type { Pool, PoolClient } from 'pg';
import { semesterName } from '../repositories/AdminLookupRepository.ts';
import { semesterReferenceAcademicYear } from '../helper/semesterReference.ts';

/** Shared reference presentation; does not establish scoring entitlement or calendar applicability. */
export type SemesterReferenceRow = { semesterId: string; code: string; startsOn: string; endsOn: string };
export function presentSemesterReferences(rows: readonly SemesterReferenceRow[], academicYear?: string) {
	return { items: rows.map(({ code, ...semester }) => ({
		...semester, academicYear: semesterReferenceAcademicYear(code, semester.startsOn),
		name: /^Q[1-4]\d{4}$/.test(code) ? `${code.slice(0, 2)}/${code.slice(2)}` : semesterName(code),
	})).filter(semester => !academicYear || semester.academicYear === academicYear) };
}

type StudentReference = {
	program_id: string | null;
	faculty_id: string | null;
	term_id: number | null;
	semester_id: number | null;
	pinned: boolean | null;
};

async function studentSemesters(db: PoolClient, subject: string) {
	const { rows } = await db.query<StudentReference>('SELECT * FROM public.student_semester_references($1)', [subject]);
	const student = { programId: rows[0]?.program_id ?? null, facultyId: rows[0]?.faculty_id ?? null };
	const data = student.programId === null ? { years: [], calendars: [], mappings: [] }
		: await ReferenceDataRepository.readResolutionData(db);
	const mapped = new Map<string, string>();
	const pinned = new Set<string>();
	const history = new Set<string>();
	for (const row of rows) {
		if (row.semester_id === null) continue;
		if (row.pinned && row.term_id !== null) pinned.add(String(row.semester_id));
		else if (row.term_id === null) history.add(String(row.semester_id));
		else mapped.set(String(row.term_id), String(row.semester_id));
	}
	return { student, data, mapped, pinned, history };
}

export async function currentStudentSemester(db: PoolClient, subject: string, day = vnDay(new Date())) {
	const { student, data, mapped } = await studentSemesters(db, subject);
	// Count competing terms before checking coverage. A missing mapping cannot break a tie.
	const scoring = termsAt(data, day, student).filter(({ term }) => term.type === 'regular' && term.conductEvaluated);
	if (scoring.length !== 1) return null;
	const { term } = scoring[0];
	return term.termId && term.endDate && term.startDate < term.endDate ? mapped.get(term.termId) ?? null : null;
}

export async function ownSemesterReferences(pool: Pool, subject: string, academicYear?: string) {
	return withTransaction(pool, async db => {
		await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
		const { student, data, mapped, pinned, history } = await studentSemesters(db, subject);
		// A historical pin survives a program transfer, inactive calendar or later calendar edits.
		const semesterIds = new Set([...pinned, ...history]);
		if (student.programId !== null) {
			for (const year of data.years) {
				const calendar = calendarFor(data, student.programId, student.facultyId, year.code);
				for (const term of calendar?.terms ?? []) {
					const id = term.termId && mapped.get(term.termId);
					if (id && term.type === 'regular' && term.conductEvaluated && term.endDate && term.startDate < term.endDate) semesterIds.add(id);
				}
			}
		}
		const { rows } = await db.query<SemesterReferenceRow>(`SELECT s.semester_id::text AS "semesterId",
				btrim(s.quarter_academic_year) AS code, to_char(s.starts_at, 'YYYY-MM-DD') AS "startsOn",
				to_char(s.ends_at, 'YYYY-MM-DD') AS "endsOn"
			FROM "Semester" s
			WHERE s.semester_id = ANY($1::integer[])
			ORDER BY s.starts_at DESC, s.semester_id DESC`, [[...semesterIds]]);
		return presentSemesterReferences(rows, academicYear);
	});
}
