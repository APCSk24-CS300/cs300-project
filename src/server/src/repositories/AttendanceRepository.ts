import type { PoolClient } from 'pg';
import { writeAudit } from './AdminAudit.ts';
import { missing } from '../services/Function7Access.ts';

export type AttendanceState = 'attended' | 'absent';
export type ReadAttendanceState = AttendanceState | 'no_information';

export interface RosterRow {
	registrationId: string;
	studentNumber: string;
	studentName: string;
	attendanceState: ReadAttendanceState;
	revision: string | null;
	recordedAt: string | null;
	verified: boolean;
}

export async function attendanceRoster(db: Pick<PoolClient, 'query'>, activityId: string, sessionId: string) {
	const session = await db.query('SELECT 1 FROM "ActivitySchedule" WHERE activity_id = $1 AND schedule_id = $2', [activityId, sessionId]);
	if (!session.rowCount) return missing();
	const { rows: gaps } = await db.query(`SELECT 1 FROM "Registration" r WHERE r.activity_id = $1 AND r.status = 'confirmed'
			AND NOT EXISTS (SELECT 1 FROM "RegistrationSession" rs WHERE rs.registration_id = r.registration_id)
			LIMIT 1`, [activityId]);
	const { rows } = await db.query<RosterRow>(`SELECT r.registration_id::text AS "registrationId", r.user_id AS "studentNumber",
			u.full_name AS "studentName", COALESCE(a.status, 'no_information') AS "attendanceState",
			a.revision::text, a.recorded_at::text AS "recordedAt",
			EXISTS (SELECT 1 FROM "Participation" p WHERE p.registration_id = r.registration_id) AS verified
			FROM "RegistrationSession" rs JOIN "Registration" r USING (registration_id, activity_id)
			JOIN "User" u ON u.user_id = r.user_id
			LEFT JOIN "Attendance" a USING (activity_id, schedule_id, registration_id)
			WHERE rs.activity_id = $1 AND rs.schedule_id = $2 AND r.status = 'confirmed'
			ORDER BY r.user_id, r.registration_id`, [activityId, sessionId]);
	return { rows, supported: gaps.length === 0 };
}

export async function writeAttendance(db: Pick<PoolClient, 'query'>, input: {
	activityId: string; sessionId: string; actor: string; previewId: string;
	current: RosterRow; proposed: AttendanceState; officeOverride: boolean;
}) {
	const { activityId, sessionId, actor, current, proposed, previewId, officeOverride } = input;
	const result = await db.query(`INSERT INTO "Attendance" (activity_id, schedule_id, registration_id, status, recorded_by_user_id)
		SELECT $1::text,$2::bigint,$3::bigint,$4::text,$5::text
		WHERE $6::bigint IS NULL OR EXISTS (SELECT 1 FROM "Attendance" WHERE schedule_id = $2 AND registration_id = $3)
		ON CONFLICT (schedule_id, registration_id) DO UPDATE SET status = EXCLUDED.status,
			recorded_by_user_id = EXCLUDED.recorded_by_user_id, recorded_at = clock_timestamp(),
			revision = "Attendance".revision + 1
		WHERE "Attendance".revision = $6::bigint AND "Attendance".recorded_at = $7::timestamptz
		RETURNING revision::text`, [activityId, sessionId, current.registrationId, proposed, actor, current.revision, current.recordedAt]);
	if (!result.rowCount) return false;
	await writeAudit(db, {
		actorUserId: actor, entityType: 'Attendance', entityId: `${sessionId}:${current.registrationId}`,
		action: 'attendance.record', before: { status: current.attendanceState, revision: current.revision },
		after: { activityId, sessionId, registrationId: current.registrationId, previewId, status: proposed,
			revision: result.rows[0].revision, ...(officeOverride ? { actorScope: 'office-override' } : {}) },
	});
	return true;
}
