import type { ActivityBaseConfiguration } from './ActivityTrainingPolicyRepository.ts';
import type { PoolClient } from 'pg';
import { readActivityAwardEvidence } from './ActivityAwardRepository.ts';
import type { readActivityPolicy } from '../services/Function7Policy.ts';

export const completedTransition = `entity_type = 'Activity' AND action = 'activity.transition'
	AND before_values->>'status' = 'ongoing' AND after_values->>'status' = 'completed'`;

export const reliableCompletion = `CASE
	WHEN after_values->>'completedAt' ~ '^\\d{4}-\\d{2}-\\d{2}T.*(Z|[+-]\\d{2}:\\d{2})$'
		AND pg_input_is_valid(after_values->>'completedAt', 'timestamp with time zone')
	THEN (after_values->>'completedAt')::timestamptz END`;

export async function participationEvidence(db: PoolClient, activityId: string) {
	const anchor = await db.query<{ occurred_at: Date }>(
		`SELECT occurred_at FROM "AuditLog" WHERE entity_id = $1 AND ${completedTransition} ORDER BY audit_id LIMIT 2`, [activityId]);
	const { rows } = await db.query<{
		registrationId: string; studentNumber: string; studentName: string;
		attended: number; associated: number; verified: boolean; mandatoryMet: boolean;
	}>(`SELECT r.registration_id::text AS "registrationId", r.user_id AS "studentNumber", u.full_name AS "studentName",
		count(DISTINCT rs.schedule_id)::int AS associated,
		count(DISTINCT rs.schedule_id) FILTER (WHERE a.status = 'attended')::int AS attended,
		NOT EXISTS (SELECT 1 FROM "ActivitySchedule" mandatory WHERE mandatory.activity_id=$1
			AND (to_jsonb(mandatory)->>'is_mandatory')::boolean AND NOT EXISTS (
				SELECT 1 FROM "RegistrationSession" assigned JOIN "Attendance" attended USING (activity_id, registration_id, schedule_id)
				WHERE assigned.registration_id=r.registration_id AND assigned.schedule_id=mandatory.schedule_id
					AND attended.status='attended')) AS "mandatoryMet",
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

type Student = { registrationId: string; studentNumber: string; studentName: string };

export interface ProposalEvidence {
	baseScoreFence?: string;
	ownerEligibility?: { revision: string; required: { registrationId: string; sessionIds: string[]; met: boolean }[] };
	activity: { activityId: string; minimum: number | null; scoringSemesterId: string | null };
	completion: { auditId: string; completedAt: string | null }[];
	sessions: {
		sessionId: string; valid: boolean; saved: boolean; revision: string | null;
		mandatory?: boolean;
		members: { registrationId: string; studentNumber: string }[];
	}[];
	registrations: (Student & { studentIdentity: boolean; confirmedAt: string | null; sessionIds: string[] })[];
	policy: { authority: 'unavailable'; designatedSemester: unknown; bindings: unknown[]; semesterVersions: unknown[];
		ownerEvidence?: Awaited<ReturnType<typeof readActivityPolicy>>['evidence'];
		activityBinding?: ActivityBaseConfiguration['binding'] };
	awards: { authority: 'unavailable'; participations: unknown[]; scores: unknown[]; changes: unknown[]; adjustments: unknown[];
		appeals: unknown[]; recognitions: unknown[]; sharedEvidence?: NonNullable<Awaited<ReturnType<typeof readActivityAwardEvidence>>> };
}

/** Read the complete activity evidence in the caller's scoped transaction. */
export async function savedParticipationEvidence(db: PoolClient, activityId: string): Promise<ProposalEvidence> {
	await db.query("SET LOCAL TIME ZONE 'UTC'");
	const { rows } = await db.query<{ evidence: ProposalEvidence }>(`
		WITH registrations AS (
			SELECT * FROM "Registration" WHERE activity_id = $1
		), participation AS (
			SELECT p.* FROM "Participation" p JOIN registrations r USING (registration_id)
		), participation_scores AS (
			SELECT t.score_id FROM "TrainingScore" t JOIN participation p USING (participation_id)
		), appeals AS (
			SELECT ap.* FROM "Appeal" ap WHERE ap.activity_id = $1
				OR ap.registration_id IN (SELECT registration_id FROM registrations)
				OR ap.score_id IN (SELECT score_id FROM participation_scores)
				OR ap.appeal_id IN (SELECT c.appeal_id FROM "ScoreChange" c JOIN participation_scores USING (score_id))
				OR ap.appeal_id IN (SELECT d.appeal_id FROM "ScoreAdjustment" d JOIN participation_scores USING (score_id))
		), recognitions AS (
			SELECT rec.* FROM "Recognition" rec JOIN appeals USING (appeal_id)
		), scores AS (
			SELECT t.* FROM "TrainingScore" t WHERE t.participation_id IN (SELECT participation_id FROM participation)
				OR t.recognition_id IN (SELECT recognition_id FROM recognitions)
		), bindings AS (
			SELECT p.*, s.base_points FROM "ActivityScore" s JOIN "ScoringPolicyVersion" p USING (policy_version_id)
			WHERE s.activity_id = $1
		)
		SELECT jsonb_build_object(
			'activity', jsonb_build_object('activityId', a.activity_id, 'title', a.title, 'categoryId', a.category_id,
				'organizationId', a.organization_id::text, 'organizationName', o.name, 'minimum', a.min_attended_sessions,
			'registrationMinimum', to_jsonb(a)->'min_sessions_required', 'attendanceRule', a.attendance_rule,
				'scoringSemesterId', a.scoring_semester_id::text, 'semesterId', a.semester_id, 'secondSemesterId', a.second_semester_id),
			'completion', ARRAY(SELECT jsonb_build_object('auditId', audit_id::text, 'completedAt', ${reliableCompletion})
				FROM "AuditLog" WHERE entity_id = a.activity_id AND ${completedTransition} ORDER BY audit_id),
			'sessions', ARRAY(SELECT jsonb_build_object('sessionId', s.schedule_id::text, 'startsAt', s.starts_at, 'endsAt', s.ends_at,
					'valid', isfinite(s.starts_at) AND isfinite(s.ends_at) AND s.starts_at < s.ends_at,
					'location', s.location, 'accessMode', s.access_mode, 'accessLink', s.access_link, 'capacity', s.capacity,
					'saved', COALESCE(l.is_saved, false), 'revision', l.revision::text,
					'members', ARRAY(SELECT jsonb_build_object('registrationId', m.registration_id::text, 'studentNumber', m.student_id)
						FROM "AttendanceListMember" m WHERE m.activity_id = $1 AND m.schedule_id = s.schedule_id ORDER BY m.registration_id))
					|| jsonb_strip_nulls(jsonb_build_object('mandatory', to_jsonb(s)->'is_mandatory'))
				FROM "ActivitySchedule" s LEFT JOIN "AttendanceList" l USING (activity_id, schedule_id)
				WHERE s.activity_id = $1 ORDER BY s.schedule_id),
			'registrations', ARRAY(SELECT jsonb_build_object('registrationId', r.registration_id::text, 'studentNumber', r.user_id,
					'studentName', u.full_name, 'studentIdentity', u.user_id IS NOT NULL AND st.user_id IS NOT NULL AND EXISTS (
						SELECT FROM "UserRole" ur JOIN "Role" ro USING (role_id) WHERE ur.user_id = r.user_id AND ro.code = 'student'),
					'confirmedAt', r.confirmed_at, 'sessionIds', ARRAY(SELECT rs.schedule_id::text FROM "RegistrationSession" rs
						WHERE rs.activity_id = $1 AND rs.registration_id = r.registration_id ORDER BY rs.schedule_id))
				FROM registrations r LEFT JOIN "Student" st USING (user_id) LEFT JOIN "User" u USING (user_id)
				WHERE r.status = 'confirmed' ORDER BY r.user_id COLLATE "C", r.registration_id),
			'policy', jsonb_build_object('authority', 'unavailable',
				'designatedSemester', (SELECT to_jsonb(semester) FROM "Semester" semester WHERE semester.semester_id = a.scoring_semester_id),
				'bindings', ARRAY(SELECT to_jsonb(b) || jsonb_build_object('policy_version_id', b.policy_version_id::text,
					'criterion_id', b.criterion_id::text) FROM bindings b ORDER BY b.policy_version_id),
				'semesterVersions', ARRAY(SELECT to_jsonb(p) || jsonb_build_object('policy_version_id', p.policy_version_id::text,
					'criterion_id', p.criterion_id::text, 'criterionVersion', c.version, 'criterionActive', c.is_active)
					FROM "ScoringPolicyVersion" p JOIN "ScoreCriterion" c USING (criterion_id)
					WHERE p.semester_id = a.scoring_semester_id AND p.criterion_id IN (SELECT criterion_id FROM bindings)
					ORDER BY p.policy_version_id)),
			'awards', jsonb_build_object('authority', 'unavailable',
				'participations', ARRAY(SELECT jsonb_build_array(p.participation_id::text, p.registration_id::text, p.verified_at,
					p.verified_by_user_id, p.invalidated_at) FROM participation p ORDER BY p.participation_id),
				'scores', ARRAY(SELECT jsonb_build_array(t.score_id::text, t.participation_id::text, t.recognition_id::text,
					t.policy_version_id::text, t.criterion_id::text, t.semester_id, t.base_points, t.weighted_points, t.points_awarded,
					t.awarded_at, t.awarded_by_user_id) FROM scores t ORDER BY t.score_id),
				'changes', ARRAY(SELECT jsonb_build_array(c.change_id::text, c.score_id::text, c.appeal_id::text, c.old_points,
					c.new_points, c.changed_by_user_id, c.changed_at) FROM "ScoreChange" c JOIN scores USING (score_id) ORDER BY c.change_id),
				'adjustments', ARRAY(SELECT jsonb_build_array(d.adjustment_id::text, d.score_id::text, d.change_id::text, d.appeal_id::text,
					d.delta, d.approved_by_user_id, d.approved_at) FROM "ScoreAdjustment" d JOIN scores USING (score_id) ORDER BY d.adjustment_id),
				'appeals', ARRAY(SELECT jsonb_build_array(ap.appeal_id::text, ap.submitted_by_user_id, ap.activity_id, ap.registration_id::text,
					ap.score_id::text, ap.type, ap.issue_type, ap.status, ap.reviewed_by_user_id, ap.reviewed_at)
					FROM appeals ap ORDER BY ap.appeal_id),
				'recognitions', ARRAY(SELECT jsonb_build_array(rec.recognition_id::text, rec.appeal_id::text, rec.policy_version_id::text,
					rec.criterion_id::text, rec.semester_id) FROM recognitions rec ORDER BY rec.recognition_id))
		) AS evidence FROM "Activity" a JOIN "Organization" o USING (organization_id) WHERE a.activity_id = $1`, [activityId]);
	const { evidence } = rows[0];
	const sharedEvidence = await readActivityAwardEvidence(db, activityId);
	// Empty storage carries the same information as the C1 evidence.
	if (sharedEvidence) evidence.awards.sharedEvidence = sharedEvidence;
	return evidence;
}
