import type { PoolClient } from 'pg';

export const completedTransition = `entity_type = 'Activity' AND action = 'activity.transition'
	AND before_values->>'status' = 'ongoing' AND after_values->>'status' = 'completed'`;

export async function participationEvidence(db: PoolClient, activityId: string) {
	const anchor = await db.query<{ occurred_at: Date }>(
		`SELECT occurred_at FROM "AuditLog" WHERE entity_id = $1 AND ${completedTransition} ORDER BY audit_id LIMIT 2`, [activityId]);
	const { rows } = await db.query<{
		registrationId: string; studentNumber: string; studentName: string;
		attended: number; associated: number; verified: boolean;
	}>(`SELECT r.registration_id::text AS "registrationId", r.user_id AS "studentNumber", u.full_name AS "studentName",
		count(DISTINCT rs.schedule_id)::int AS associated,
		count(DISTINCT rs.schedule_id) FILTER (WHERE a.status = 'attended')::int AS attended,
		(p.participation_id IS NOT NULL AND p.invalidated_at IS NULL) AS verified
		FROM "Registration" r JOIN "User" u ON u.user_id = r.user_id
		LEFT JOIN "RegistrationSession" rs USING (activity_id, registration_id)
		LEFT JOIN "Attendance" a ON a.activity_id = rs.activity_id AND a.registration_id = rs.registration_id AND a.schedule_id = rs.schedule_id
		LEFT JOIN "Participation" p ON p.registration_id = r.registration_id
		WHERE r.activity_id = $1 AND r.status = 'confirmed'
		GROUP BY r.registration_id, u.full_name, p.participation_id, p.invalidated_at
		ORDER BY r.user_id, r.registration_id`, [activityId]);
	const schedules = await db.query<{ count: number }>(
		'SELECT count(*)::int FROM "ActivitySchedule" WHERE activity_id = $1', [activityId]);
	return { completedAt: anchor.rowCount === 1 ? anchor.rows[0].occurred_at : null, rows, sessionCount: schedules.rows[0].count };
}
