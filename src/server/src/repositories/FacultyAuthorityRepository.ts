import type { Pool, PoolClient } from 'pg';
import { requestUnavailable } from '../middleware/RequireRequestAccess.ts';

// Shared with the statement-level authority writer locks in migrations 026 and 027.
export async function fenceFacultyAuthority(db: PoolClient) {
	const { rows: [result] } = await db.query<{ held: boolean }>(
		'SELECT pg_try_advisory_xact_lock_shared(73002, 1) AS held');
	return result.held;
}

/** The authority lock must precede the snapshot, including when the first request read waits. */
export async function withFacultyReviewSnapshot<T>(pool: Pick<Pool, 'connect'>, run: (db: PoolClient) => Promise<T>) {
	const db = await pool.connect();
	let locked = false;
	let discard = false;
	try {
		const { rows: [lock] } = await db.query<{ held: boolean }>('SELECT pg_try_advisory_lock_shared(73002, 1) AS held');
		if (!lock.held) return requestUnavailable();
		locked = true;
		await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
		try {
			const result = await run(db);
			await db.query('COMMIT');
			return result;
		} catch (error) {
			try { await db.query('ROLLBACK'); } catch { discard = true; }
			throw error;
		}
	} finally {
		if (locked && !discard) {
			try {
				const { rows: [unlock] } = await db.query<{ released: boolean }>('SELECT pg_advisory_unlock_shared(73002, 1) AS released');
				discard = !unlock.released;
			} catch { discard = true; }
		}
		db.release(discard);
	}
}

export async function readOffice(db: PoolClient, officeId: string) {
	const { rowCount } = await db.query(`SELECT 1 FROM "Organization"
		WHERE organization_id=$1 AND type='student_affairs_office' AND is_active`, [officeId]);
	return rowCount === 1;
}

export async function readOfficeMemberships(db: PoolClient, officeId: string, managerIds: readonly string[]) {
	const { rows } = await db.query<{ user_id: string; membership_id: string }>(`SELECT user_id, membership_id::text
		FROM "OrganizationMember" WHERE organization_id=$1 AND user_id=ANY($2::text[])
		AND starts_at<=statement_timestamp() AND (ends_at IS NULL OR ends_at>statement_timestamp())
		ORDER BY membership_id`, [officeId, managerIds]);
	return rows;
}

export async function readManagerFaculties(db: PoolClient, managerId: string) {
	const { rows } = await db.query<{ faculty_id: string; revision: number; active: boolean }>(
		'SELECT * FROM public.manager_faculty_for($1) ORDER BY faculty_id', [managerId]);
	return rows;
}

export async function readFacultyCandidates(db: PoolClient, facultyId: string) {
	const { rows } = await db.query<{ manager_user_id: string }>(
		'SELECT manager_user_id FROM public.faculty_manager_candidates($1)', [facultyId]);
	return rows.map(row => row.manager_user_id);
}

export async function readCertifiedFaculties(db: PoolClient, semesterId: string, studentIds: readonly string[]) {
	const { rows } = await db.query<{ student_user_id: string; faculty_id: string | null; revision: number }>(
		'SELECT * FROM public.certified_faculty_for($1, $2)', [studentIds, semesterId]);
	return rows;
}

export async function readCurrentFaculty(db: PoolClient, studentId: string) {
	const { rows: [row] } = await db.query<{ faculty_id: string }>(
		'SELECT faculty_id FROM "Student" WHERE user_id=$1', [studentId]);
	return row?.faculty_id ?? null;
}

export async function readActivityCandidates(db: PoolClient, activityId: string) {
	const { rows } = await db.query<{ user_id: string }>(`SELECT m.user_id FROM "ActivityManage" a
		JOIN "Manager" m USING (user_id) WHERE a.activity_id=$1 ORDER BY m.user_id`, [activityId]);
	return rows.map(row => row.user_id);
}
