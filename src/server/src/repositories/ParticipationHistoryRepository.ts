import type { Pool } from 'pg';
import type { PageParams } from '../helper/adminResponses.ts';
import { completedTransition } from './ParticipationReviewRepository.ts';

interface HistoryFilter { semesterId?: string; activityId?: string; registrationId?: string }

export interface HistoryEvidence {
	registrationId: string;
	activityId: string;
	title: string;
	completedAt: string | null;
	scoringSemesterId: string | null;
	semesterIds: (string | null)[];
	minimum: number | null;
	sessions: number;
	associated: number;
	attended: number;
	verifiedAt: string | null;
	invalidatedAt: string | null;
	verificationAuditId: string | null;
	corrected: boolean;
}

export async function readParticipationHistory(pool: Pool, subject: string, filter: HistoryFilter, { page, limit }: PageParams) {
	// Page the student's completed Confirmed registrations before reading attendance and private audit evidence.
	const result = await pool.query<{ total: number; evidence: HistoryEvidence | null }>(`
		WITH owned AS (
			SELECT r.registration_id, a.activity_id, a.title, a.semester_id, a.second_semester_id,
				a.scoring_semester_id, a.min_attended_sessions
			FROM "Registration" r JOIN "Activity" a USING (activity_id)
			WHERE r.user_id = $1 AND r.status = 'confirmed' AND a.status = 'completed'
				AND ($2::int IS NULL OR $2 IN (a.semester_id, a.second_semester_id))
				AND ($3::text IS NULL OR a.activity_id = $3)
				AND ($4::bigint IS NULL OR r.registration_id = $4)
		), selected AS (
			SELECT owned.*, transition.completed_at FROM owned
			LEFT JOIN LATERAL (
				SELECT CASE WHEN count(*) = 1 THEN min(occurred_at) END AS completed_at
				FROM (SELECT occurred_at FROM "AuditLog" WHERE entity_id = owned.activity_id
					AND ${completedTransition} LIMIT 2) events
			) transition ON true
			ORDER BY transition.completed_at DESC NULLS LAST, registration_id DESC
			LIMIT $5 OFFSET $6
		)
		SELECT totals.total, row_to_json(evidence) AS evidence
		FROM (SELECT count(*)::int AS total FROM owned) totals
		LEFT JOIN selected s ON true
		LEFT JOIN LATERAL (
			SELECT s.registration_id::text AS "registrationId", s.activity_id AS "activityId", s.title,
				s.completed_at AS "completedAt", s.scoring_semester_id::text AS "scoringSemesterId",
				ARRAY[s.semester_id::text, s.second_semester_id::text] AS "semesterIds",
				s.min_attended_sessions AS minimum, schedule.total AS sessions,
				attendance.associated, attendance.attended, p.verified_at AS "verifiedAt", p.invalidated_at AS "invalidatedAt",
				audit.success_id AS "verificationAuditId", audit.corrected
			FROM (SELECT count(*)::int AS total FROM "ActivitySchedule" WHERE activity_id = s.activity_id) schedule
			CROSS JOIN LATERAL (
				SELECT count(DISTINCT rs.schedule_id)::int AS associated,
					count(DISTINCT rs.schedule_id) FILTER (WHERE a.status = 'attended')::int AS attended
				FROM "RegistrationSession" rs
				LEFT JOIN "Attendance" a USING (activity_id, registration_id, schedule_id)
				WHERE rs.activity_id = s.activity_id AND rs.registration_id = s.registration_id
			) attendance
			LEFT JOIN "Participation" p ON p.registration_id = s.registration_id
			CROSS JOIN LATERAL (
				SELECT max(log.audit_id) FILTER (
					WHERE p.participation_id IS NULL AND log.action = 'participation.verify'
						AND log.after_values->>'participationId' ~ '^[1-9][0-9]{0,18}$'
						AND log.after_values->>'creditOutcome' IN ('awarded','already_credited','requalified')
						AND (s.completed_at IS NULL OR log.occurred_at >= s.completed_at)
				)::text AS success_id,
				COALESCE(bool_or(log.action = 'attendance.correct'
					AND log.before_values->>'status' IN ('attended','absent','no_information')
					AND log.after_values->>'status' IN ('attended','absent','no_information')
					AND log.before_values->>'status' <> log.after_values->>'status'), false) AS corrected
				FROM "AuditLog" log
				WHERE log.entity_type = 'Registration' AND log.entity_id = s.registration_id::text
					AND log.action IN ('participation.verify', 'attendance.correct')
					AND log.after_values->>'activityId' = s.activity_id
					AND log.after_values->>'registrationId' = s.registration_id::text
			) audit
			WHERE s.registration_id IS NOT NULL
		) evidence ON true
		ORDER BY s.completed_at DESC NULLS LAST, s.registration_id DESC`,
	[subject, filter.semesterId ?? null, filter.activityId ?? null, filter.registrationId ?? null, limit, (page - 1) * limit]);
	return { total: result.rows[0].total, rows: result.rows.flatMap(row => row.evidence ? [row.evidence] : []) };
}
