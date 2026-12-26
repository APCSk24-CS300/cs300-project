import type { Pool } from 'pg';
import type { PageParams } from '../helper/adminResponses.ts';
import { completedTransition, reliableCompletion, savedParticipationEvidence } from './ParticipationReviewRepository.ts';
import { matchesOfficialParticipationEvidence } from '../services/ParticipationProposal.ts';
import { withTransaction } from './AdminAudit.ts';

interface HistoryFilter { semesterId?: string; activityId?: string; registrationId?: string; semesterIds?: string[]; q?: string }

export interface HistoryEvidence {
	registrationId: string;
	activityId: string;
	title: string;
	completedAt: string | null;
	scoringSemesterId: string | null;
	semesterIds: (string | null)[];
	minimum: number | null;
	sessions: number;
	scheduleTimes?: { sessionId: string; startsAt: string; endsAt: string }[];
	associated: number;
	attended: number;
	verifiedAt: string | null;
	invalidatedAt: string | null;
	verificationAuditId: string | null;
	corrected: boolean;
	revisedAttendance: boolean;
	official: { evaluated: boolean; eligible: boolean; attended: number } | null;
	officialVersion?: { version: number; confirmedAt: string; state: 'current' | 'pending_reconfirmation' | 'unavailable' };
}

export async function readParticipationHistory(pool: Pool, subject: string, filter: HistoryFilter, { page, limit }: PageParams) {
	return withTransaction(pool, async db => {
		await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
		const result = await selectOwnedHistory(db, subject, filter, { page, limit });
		const revisions = new Map<string, HistoryEvidence['officialVersion']>();
		const rows: HistoryEvidence[] = [];
		for (const { evidence, revision } of result.rows) {
			if (!evidence) continue;
			if (revision && !revisions.has(evidence.activityId)) {
				const { version, confirmedAt, evidenceKey } = revision;
				let state: NonNullable<HistoryEvidence['officialVersion']>['state'] = 'unavailable';
				if (evidenceKey && evidence.revisedAttendance) {
					const current = await savedParticipationEvidence(db, evidence.activityId);
					if (current.completion.length === 1 && current.completion[0].completedAt) {
						state = matchesOfficialParticipationEvidence(current, evidenceKey) ? 'current' : 'pending_reconfirmation';
					}
				}
				revisions.set(evidence.activityId, { version, confirmedAt, state });
			}
			const officialVersion = revisions.get(evidence.activityId);
			rows.push({ ...evidence, officialVersion });
		}
		return { total: result.rows[0].total, rows };
	});
}

async function selectOwnedHistory(db: Pick<Pool, 'query'>, subject: string, filter: HistoryFilter, { page, limit }: PageParams) {
	// Page the student's current or officially evaluated registrations before reading private evidence.
	return db.query<{ total: number; evidence: HistoryEvidence | null;
		revision: { version: number; confirmedAt: string; evidenceKey: string } | null }>(`
		WITH owned AS (
			SELECT r.registration_id, a.activity_id, a.title, a.semester_id, a.second_semester_id,
				a.scoring_semester_id, a.min_attended_sessions
			FROM "Registration" r JOIN "Activity" a USING (activity_id)
			WHERE r.user_id = $1 AND a.status = 'completed'
				AND (r.status = 'confirmed' OR EXISTS (
					SELECT FROM (SELECT snapshot FROM "ParticipationListVersion" WHERE activity_id = r.activity_id
						ORDER BY version DESC LIMIT 1) latest
					CROSS JOIN LATERAL jsonb_array_elements(latest.snapshot->'evidence'->'registrations') entry
					WHERE entry->>'registrationId' = r.registration_id::text AND entry->>'studentNumber' = $1
				))
				AND ($2::int IS NULL OR $2 IN (a.semester_id, a.second_semester_id))
				AND ($3::text IS NULL OR a.activity_id = $3)
				AND ($4::bigint IS NULL OR r.registration_id = $4)
				AND ($7::int[] IS NULL OR a.semester_id = ANY($7) OR a.second_semester_id = ANY($7))
				AND ($8::text IS NULL OR strpos(lower(translate(normalize(a.activity_id, NFC), 'àáâãäåèéêëìíîïòóôõöùúûüýÿāăąēĕėęěĩīĭįōŏőũūŭůűųŷơưǎǐǒǔǖǘǚǜǟǡǫǭǻȁȃȅȇȉȋȍȏȕȗȧȩȫȭȯȱȳḁḕḗḙḛḝḭḯṍṏṑṓṳṵṷṹṻẏẙạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđÀÁÂÃÄÅÈÉÊËÌÍÎÏÒÓÔÕÖÙÚÛÜÝŸĀĂĄĒĔĖĘĚĨĪĬĮŌŎŐŨŪŬŮŰŲŶƠƯǍǏǑǓǕǗǙǛǞǠǪǬǺȀȂȄȆȈȊȌȎȔȖȦȨȪȬȮȰȲḀḔḖḘḚḜḬḮṌṎṐṒṲṴṶṸṺẎẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴỶỸĐ', 'aaaaaaeeeeiiiiooooouuuuyyaaaeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyydaaaaaaeeeeiiiiooooouuuuyyaaaeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyyd')), lower(translate(normalize($8::text, NFC), 'àáâãäåèéêëìíîïòóôõöùúûüýÿāăąēĕėęěĩīĭįōŏőũūŭůűųŷơưǎǐǒǔǖǘǚǜǟǡǫǭǻȁȃȅȇȉȋȍȏȕȗȧȩȫȭȯȱȳḁḕḗḙḛḝḭḯṍṏṑṓṳṵṷṹṻẏẙạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđÀÁÂÃÄÅÈÉÊËÌÍÎÏÒÓÔÕÖÙÚÛÜÝŸĀĂĄĒĔĖĘĚĨĪĬĮŌŎŐŨŪŬŮŰŲŶƠƯǍǏǑǓǕǗǙǛǞǠǪǬǺȀȂȄȆȈȊȌȎȔȖȦȨȪȬȮȰȲḀḔḖḘḚḜḬḮṌṎṐṒṲṴṶṸṺẎẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴỶỸĐ', 'aaaaaaeeeeiiiiooooouuuuyyaaaeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyydaaaaaaeeeeiiiiooooouuuuyyaaaeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyyd'))) > 0 OR
					strpos(lower(translate(normalize(COALESCE((SELECT activity_title FROM "ParticipationListVersion" WHERE activity_id = a.activity_id ORDER BY version DESC LIMIT 1), a.title), NFC), 'àáâãäåèéêëìíîïòóôõöùúûüýÿāăąēĕėęěĩīĭįōŏőũūŭůűųŷơưǎǐǒǔǖǘǚǜǟǡǫǭǻȁȃȅȇȉȋȍȏȕȗȧȩȫȭȯȱȳḁḕḗḙḛḝḭḯṍṏṑṓṳṵṷṹṻẏẙạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđÀÁÂÃÄÅÈÉÊËÌÍÎÏÒÓÔÕÖÙÚÛÜÝŸĀĂĄĒĔĖĘĚĨĪĬĮŌŎŐŨŪŬŮŰŲŶƠƯǍǏǑǓǕǗǙǛǞǠǪǬǺȀȂȄȆȈȊȌȎȔȖȦȨȪȬȮȰȲḀḔḖḘḚḜḬḮṌṎṐṒṲṴṶṸṺẎẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴỶỸĐ', 'aaaaaaeeeeiiiiooooouuuuyyaaaeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyydaaaaaaeeeeiiiiooooouuuuyyaaaeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyyd')), lower(translate(normalize($8::text, NFC), 'àáâãäåèéêëìíîïòóôõöùúûüýÿāăąēĕėęěĩīĭįōŏőũūŭůűųŷơưǎǐǒǔǖǘǚǜǟǡǫǭǻȁȃȅȇȉȋȍȏȕȗȧȩȫȭȯȱȳḁḕḗḙḛḝḭḯṍṏṑṓṳṵṷṹṻẏẙạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđÀÁÂÃÄÅÈÉÊËÌÍÎÏÒÓÔÕÖÙÚÛÜÝŸĀĂĄĒĔĖĘĚĨĪĬĮŌŎŐŨŪŬŮŰŲŶƠƯǍǏǑǓǕǗǙǛǞǠǪǬǺȀȂȄȆȈȊȌȎȔȖȦȨȪȬȮȰȲḀḔḖḘḚḜḬḮṌṎṐṒṲṴṶṸṺẎẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴỶỸĐ', 'aaaaaaeeeeiiiiooooouuuuyyaaaeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyydaaaaaaeeeeiiiiooooouuuuyyaaaeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyyd'))) > 0)
		), selected AS (
			SELECT owned.*, latest.snapshot, latest.audit_id, latest.version, latest.confirmed_at, latest.evidence_key,
				latest.scoring_semester_id AS official_semester_id,
				latest.activity_title AS official_title, latest.minimum_attended_sessions AS official_minimum,
				COALESCE(latest.completed_at, transition.completed_at) AS completed_at, transition.revised_attendance
			FROM owned
			LEFT JOIN LATERAL (
				SELECT snapshot, audit_id, version, confirmed_at, evidence_key,
					scoring_semester_id, activity_title, minimum_attended_sessions, completed_at
				FROM "ParticipationListVersion" WHERE activity_id = owned.activity_id ORDER BY version DESC LIMIT 1
			) latest ON true
			LEFT JOIN LATERAL (
				SELECT CASE WHEN count(*) = 1 THEN COALESCE(min(actual), CASE WHEN NOT mode.revised THEN min(occurred_at) END) END AS completed_at,
					(mode.revised OR (count(*) = 1 AND min(actual) IS NOT NULL)) AS revised_attendance
				FROM (SELECT EXISTS (SELECT FROM "AttendanceList" WHERE activity_id = owned.activity_id) AS revised) mode
				LEFT JOIN (SELECT occurred_at, ${reliableCompletion} AS actual FROM "AuditLog" WHERE entity_id = owned.activity_id
					AND ${completedTransition} LIMIT 2) events
				ON true GROUP BY mode.revised
			) transition ON true
			ORDER BY completed_at DESC NULLS LAST, registration_id DESC
			LIMIT $5 OFFSET $6
		)
		SELECT totals.total, row_to_json(evidence) AS evidence,
			CASE WHEN s.version IS NOT NULL THEN jsonb_build_object(
				'version', s.version, 'confirmedAt', s.confirmed_at, 'evidenceKey', s.evidence_key) END AS revision
		FROM (SELECT count(*)::int AS total FROM owned) totals
		LEFT JOIN selected s ON true
		LEFT JOIN LATERAL (
			SELECT s.registration_id::text AS "registrationId", s.activity_id AS "activityId", COALESCE(s.official_title, s.title) AS title,
				s.completed_at AS "completedAt", COALESCE(s.official_semester_id, s.scoring_semester_id)::text AS "scoringSemesterId",
				ARRAY[s.semester_id::text, s.second_semester_id::text] AS "semesterIds",
				COALESCE(s.official_minimum, s.min_attended_sessions) AS minimum,
				COALESCE(jsonb_array_length(s.snapshot->'sessions'), schedule.total) AS sessions, schedule.times AS "scheduleTimes",
				attendance.associated, attendance.attended, p.verified_at AS "verifiedAt", p.invalidated_at AS "invalidatedAt",
				CASE WHEN s.snapshot IS NULL THEN audit.success_id
					WHEN official.eligible AND (p.participation_id IS NULL OR p.invalidated_at IS NOT NULL) THEN s.audit_id::text END AS "verificationAuditId",
				CASE WHEN s.snapshot IS NULL THEN audit.corrected
					ELSE official.evaluated AND COALESCE(s.snapshot->'confirmation'->'correctedRegistrationIds' ? s.registration_id::text, false)
				END AS corrected,
				s.revised_attendance AS "revisedAttendance",
				CASE WHEN s.snapshot IS NOT NULL THEN to_jsonb(official) END AS official
			FROM (SELECT count(*)::int AS total, COALESCE(jsonb_agg(jsonb_build_object(
				'sessionId', schedule_id::text, 'startsAt', starts_at, 'endsAt', ends_at) ORDER BY starts_at, schedule_id)
				FILTER (WHERE isfinite(starts_at) AND isfinite(ends_at) AND starts_at < ends_at), '[]'::jsonb) AS times
				FROM "ActivitySchedule" WHERE activity_id = s.activity_id) schedule
			CROSS JOIN LATERAL (
				SELECT count(DISTINCT rs.schedule_id)::int AS associated,
					count(DISTINCT rs.schedule_id) FILTER (WHERE a.status = 'attended')::int AS attended
				FROM "RegistrationSession" rs
				LEFT JOIN "Attendance" a USING (activity_id, registration_id, schedule_id)
				WHERE rs.activity_id = s.activity_id AND rs.registration_id = s.registration_id
			) attendance
			CROSS JOIN LATERAL (
				SELECT EXISTS (SELECT FROM jsonb_array_elements(s.snapshot->'evidence'->'registrations') r
					WHERE r->>'registrationId' = s.registration_id::text AND r->>'studentNumber' = $1) AS evaluated,
					EXISTS (SELECT FROM jsonb_array_elements(s.snapshot->'participants') p
						WHERE p->'student'->>'registrationId' = s.registration_id::text AND p->'student'->>'studentNumber' = $1) AS eligible,
					(SELECT count(*)::int FROM jsonb_array_elements(s.snapshot->'evidence'->'sessions') session
						WHERE EXISTS (SELECT FROM jsonb_array_elements(session->'members') member
							WHERE member->>'registrationId' = s.registration_id::text AND member->>'studentNumber' = $1)) AS attended
			) official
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
	[subject, filter.semesterId ?? null, filter.activityId ?? null, filter.registrationId ?? null, limit, (page - 1) * limit, filter.semesterIds ?? null, filter.q ?? null]);
}
