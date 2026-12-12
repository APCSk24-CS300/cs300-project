import type { Pool } from 'pg';
import { semesterName } from '../repositories/AdminLookupRepository.ts';

export async function ownSemesterReferences(pool: Pool, subject: string, academicYear?: string) {
	const { rows } = await pool.query<{
		semesterId: string; academicYear: string; code: string; startsOn: string; endsOn: string;
	}>(`SELECT s.semester_id::text AS "semesterId", y.year || '-' || (y.year + 1) AS "academicYear",
			btrim(s.quarter_academic_year) AS code, to_char(s.starts_at, 'YYYY-MM-DD') AS "startsOn",
			to_char(s.ends_at, 'YYYY-MM-DD') AS "endsOn"
		FROM "Student" student CROSS JOIN "Semester" s
		CROSS JOIN LATERAL (
			SELECT extract(year FROM s.starts_at)::int - (extract(month FROM s.starts_at) < 8)::int AS year
		) y
		WHERE student.user_id = $1 AND ($2::text IS NULL OR y.year || '-' || (y.year + 1) = $2)
		ORDER BY s.starts_at DESC, s.semester_id DESC`, [subject, academicYear ?? null]);
	return { items: rows.map(({ code, ...semester }) => ({
		...semester, name: /^Q[1-4]\d{4}$/.test(code) ? `${code.slice(0, 2)}/${code.slice(2)}` : semesterName(code),
	})) };
}
