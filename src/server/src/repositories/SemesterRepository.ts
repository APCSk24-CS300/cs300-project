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

export async function verifiedDesignatedActivitySemester(db: Pick<PoolClient, 'query'>, semesterId: string, activityId: string) {
	const { rows: [row] } = await db.query<{ verified: boolean }>(`SELECT EXISTS (
		SELECT FROM "Activity" a JOIN "ActivityTrainingPolicy" b USING (activity_id)
		JOIN "SemesterTrainingPolicy" p ON (p.semester_id,p.policy_key,p.interpretation_revision)=
			(b.semester_id,b.policy_key,b.interpretation_revision)
		WHERE a.activity_id=$2 AND a.scoring_semester_id=$1 AND b.semester_id=$1
			AND b.published_at<=statement_timestamp()
			AND (SELECT coalesce(bool_and(isfinite(s.starts_at) AND isfinite(s.ends_at) AND s.starts_at<s.ends_at),false)
				FROM "ActivitySchedule" s WHERE s.activity_id=a.activity_id)
	) AS verified`, [semesterId, activityId]);
	return row.verified;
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
