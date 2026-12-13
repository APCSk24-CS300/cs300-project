import type { PoolClient } from 'pg';

export const vietnamSemesterStart = "s.starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'";
// Calendar rows store inclusive end dates. The next term's start takes precedence
// at a boundary, and a gap in the verified calendar provides no attribution.
export const policySemesterContains = (instant: string) => `isfinite(${instant})
	AND (${instant} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN s.starts_at AND s.ends_at
	AND NOT EXISTS (SELECT FROM "Semester" next
		WHERE next.semester_id <> s.semester_id AND next.starts_at >= s.starts_at
		  AND (${instant} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= next.starts_at)`;

export async function verifiedPolicyOccurrenceInSemester(db: Pick<PoolClient, 'query'>, semesterId: string, instant: string) {
	return (await db.query(`SELECT FROM "Semester" s WHERE s.semester_id=$1
		AND ${policySemesterContains('$2::timestamptz')}`, [semesterId, instant])).rowCount === 1;
}

export async function verifiedPolicyActivityInSemester(db: Pick<PoolClient, 'query'>, semesterId: string, activityId: string) {
	return (await db.query<{ verified: boolean }>(`SELECT coalesce(bool_and(
		${policySemesterContains('a.starts_at')} AND ${policySemesterContains("(a.ends_at - interval '1 microsecond')")}
		),false) AS verified FROM "ActivitySchedule" a JOIN "Semester" s ON s.semester_id=$1
		WHERE a.activity_id=$2`, [semesterId, activityId])).rows[0].verified;
}
export const semesterContainsToday = `(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
	BETWEEN s.starts_at AND s.ends_at AND isfinite(s.starts_at) AND isfinite(s.ends_at)`;
export const currentSemesterCandidates = `SELECT s.semester_id::text AS id, btrim(s.quarter_academic_year) AS code
	FROM "Semester" s WHERE ${semesterContainsToday} ORDER BY s.semester_id LIMIT 2`;

export type SemesterReference = { id: string; code: string };
export type CurrentSemesterResolution = { kind: 'resolved'; semester: SemesterReference } |
	{ kind: 'missing' | 'ambiguous' | 'unavailable' };

export function resolveCurrentSemester(rows: readonly SemesterReference[]): CurrentSemesterResolution {
	if (rows.length !== 1) return { kind: rows.length ? 'ambiguous' : 'missing' };
	return { kind: 'resolved', semester: rows[0] };
}

export function semesterSourceUnavailable(error: unknown) {
	if (!error || typeof error !== 'object' || !('code' in error)) return false;
	return ['42P01', '42501', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', '57P01', '57P03'].includes(String(error.code)) ||
		String(error.code).startsWith('08');
}

export async function readCurrentSemester(db: Pick<PoolClient, 'query'>): Promise<CurrentSemesterResolution> {
	try {
		return resolveCurrentSemester((await db.query<SemesterReference>(currentSemesterCandidates)).rows);
	} catch (error) {
		if (semesterSourceUnavailable(error)) return { kind: 'unavailable' };
		throw error;
	}
}
