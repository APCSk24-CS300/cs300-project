import type { Pool } from 'pg';
import type { ActivityDiscoveryDetail, ActivityDiscoveryStore, ActivityDiscoverySummary, PublishedCriterion } from '../types/ActivityDiscovery.ts';
import type { DiscoveryFilters } from '../helper/validateActivityDiscoveryQuery.ts';
import { InvalidDiscoveryFilter } from '../helper/validateActivityDiscoveryQuery.ts';
import { textToDoc } from '../helper/richDocument.ts';
import { SESSION_ROOM_COLUMNS, SESSION_ROOM_JOINS, sessionRoom } from '../helper/sessionRoom.ts';
import type { NameLocale } from '../helper/localizedName.ts';
import { localizedName } from '../helper/localizedName.ts';
import { ReferenceDataRepository } from './ReferenceDataRepository.ts';
import { resolveScoringTerm, vnDay } from '../services/referenceCalendar.ts';

function likePattern(value: string): string {
	return `%${value.replace(/[\\%_]/g, '\\$&')}%`;
}

type SummaryRow = {
 training_policy_key?:string|null;training_section_key?:string|null;section_classification?:'proposed'|'confirmed';section_classification_reason?:string;
	activity_id: string; title: string; category: string; organization: string; starts_at: Date | null; ends_at: Date | null;
	location: string | null; session_count: number; has_mandatory_sessions?: boolean | null; capacity: number | null; confirmed_count: number; waitlist_count: number;
	waitlist_enabled: boolean; registration_opens_at: Date; registration_closes_at: Date; registration_state: ActivityDiscoverySummary['registrationState'];
	registration_id: string | null; registration_status: string | null; queue_position: number | null; is_followed: boolean | null;
	semester_id: number; semester_name: string; second_semester_id:number|null; second_semester_name:string|null; activity_status: ActivityDiscoverySummary['activityStatus']; topic: ActivityDiscoverySummary['topic']; score_points: string | null; criterion_id: string | null; criterion_name: string | null;
};

const BASE_SELECT = `
 SELECT to_jsonb(a)->>'training_policy_key' AS training_policy_key, to_jsonb(a)->>'training_section_key' AS training_section_key, to_jsonb(a)->>'section_classification' AS section_classification, to_jsonb(a)->>'section_classification_reason' AS section_classification_reason, a.activity_id, a.title, c.name AS category, o.name AS organization,
   min(s.starts_at) AS starts_at, max(s.ends_at) AS ends_at,
   (array_agg(s.location ORDER BY s.starts_at) FILTER (WHERE s.schedule_id IS NOT NULL))[1] AS location,
   count(DISTINCT s.schedule_id)::int AS session_count,
   COALESCE(bool_or(COALESCE((to_jsonb(s)->>'is_mandatory')::boolean, false)), false) AS has_mandatory_sessions, a.capacity,
   count(DISTINCT r.registration_id) FILTER (WHERE r.status = 'confirmed')::int AS confirmed_count,
   count(DISTINCT r.registration_id) FILTER (WHERE r.status = 'waitlisted')::int AS waitlist_count,
   COALESCE((to_jsonb(a)->>'waitlist_enabled')::boolean, false) AS waitlist_enabled, a.registration_opens_at, a.registration_closes_at,
    CASE WHEN a.registration_opens_at > now() THEN 'upcoming'
         WHEN a.registration_closes_at <= now() THEN 'closed'
         WHEN NOT EXISTS (SELECT 1 FROM "ActivitySchedule" available_session
           WHERE available_session.activity_id = a.activity_id AND
             (available_session.capacity IS NULL OR
              (SELECT count(DISTINCT rs.registration_id) FROM "RegistrationSession" rs
               JOIN "Registration" session_registration ON session_registration.registration_id = rs.registration_id
               WHERE rs.schedule_id = available_session.schedule_id AND session_registration.status = 'confirmed') < available_session.capacity)) THEN 'full'
         ELSE 'open' END AS registration_state,
   mine.registration_id::text AS registration_id, mine.status AS registration_status,
   mine.queue_sequence AS queue_position,
   CASE WHEN viewer.user_id IS NULL THEN NULL ELSE EXISTS (SELECT 1 FROM "ActivityFollow" af WHERE af.activity_id = a.activity_id AND af.user_id = $1) END AS is_followed,
   sem.semester_id, sem.quarter_academic_year AS semester_name, sem2.semester_id AS second_semester_id, sem2.quarter_academic_year AS second_semester_name, a.status AS activity_status, a.topic,
   (SELECT pts.base_points FROM activity_published_points_v pts WHERE pts.activity_id=a.activity_id) AS score_points,
   (SELECT pts.criterion_id FROM activity_published_points_v pts WHERE pts.activity_id=a.activity_id) AS criterion_id,
   (SELECT pts.criterion_name FROM activity_published_points_v pts WHERE pts.activity_id=a.activity_id) AS criterion_name
 FROM "Activity" a
 LEFT JOIN "Student" viewer ON viewer.user_id=$1
 JOIN "Organization" o ON o.organization_id = a.organization_id
 JOIN "ActivityCategory" c ON c.category_id = a.category_id
 JOIN "Semester" sem ON sem.semester_id = a.semester_id
 LEFT JOIN "Semester" sem2 ON sem2.semester_id = a.second_semester_id
 LEFT JOIN "ActivitySchedule" s ON s.activity_id = a.activity_id
 LEFT JOIN "Registration" r ON r.activity_id = a.activity_id AND r.status IN ('confirmed','waitlisted')
 LEFT JOIN LATERAL (
   SELECT r.registration_id, r.status,
     CASE WHEN r.status='waitlisted' THEN (SELECT count(*)::int FROM "Registration" queued
       WHERE queued.activity_id=r.activity_id AND queued.status='waitlisted' AND queued.queue_sequence <= r.queue_sequence) END AS queue_sequence
   FROM "Registration" r
   WHERE r.activity_id = a.activity_id AND r.user_id = $1 AND r.status IN ('confirmed','waitlisted','pending_approval')
   ORDER BY r.registered_at DESC LIMIT 1
 ) mine ON true
`;

const UPCOMING_FIRST = `CASE WHEN min(s.starts_at) IS NULL THEN 1 WHEN max(s.ends_at) < now() THEN 2 ELSE 0 END,
 CASE WHEN max(s.ends_at) >= now() THEN min(s.starts_at) END, min(s.starts_at) DESC`;

function summary(row: SummaryRow): ActivityDiscoverySummary {
	const confirmedCount = Number(row.confirmed_count ?? 0);
	return {
		trainingSection: row.training_section_key ? {policyKey:row.training_policy_key!,sectionKey:row.training_section_key,status:row.section_classification!,reason:row.section_classification_reason!} : null,
		id: row.activity_id, title: row.title, category: row.category, organization: row.organization, activityStatus:row.activity_status,
		startsAt: row.starts_at?.toISOString() ?? null, endsAt: row.ends_at?.toISOString() ?? null,
		location: row.location, sessionCount: Number(row.session_count ?? 0), hasMandatorySessions: Boolean(row.has_mandatory_sessions), capacity: row.capacity,
		confirmedCount, availableSeats: row.capacity === null ? null : Math.max(0, row.capacity - confirmedCount), waitlistEnabled: row.waitlist_enabled,
		waitlistCount: Number(row.waitlist_count ?? 0), registrationOpensAt: row.registration_opens_at.toISOString(),
		registrationClosesAt: row.registration_closes_at.toISOString(), registrationState: row.registration_state,
		myRegistration: row.registration_id ? { id: row.registration_id, status: row.registration_status!, queuePosition: row.queue_position === null ? null : Number(row.queue_position) } : null,
		isFollowed: row.is_followed, semester: { id: Number(row.semester_id), name: row.semester_name },
        semesters:[{id:Number(row.semester_id),name:row.semester_name}, ...(row.second_semester_id===null?[]:[{id:Number(row.second_semester_id),name:row.second_semester_name!}])], topic: row.topic, score: row.score_points === null ? null : { basePoints: Number(row.score_points), criterionId: row.criterion_id!, criterion: row.criterion_name! }
	};
}

/** Read-only discovery queries and idempotent follow changes over the existing activity schema. */
export class ActivityDiscoveryRepository implements ActivityDiscoveryStore {
	private readonly pool: Pool;
	constructor(pool: Pool) { this.pool = pool; }

 async publishedScoreCriteria():Promise<PublishedCriterion[]> {
  const {rows}=await this.pool.query<PublishedCriterion>(`SELECT DISTINCT pts.criterion_id::text AS value, pts.criterion_name AS label,
   pts.section_code AS "sectionCode", pts.category_code AS "categoryCode",
   pts.section_vi AS "sectionVi", pts.section_en AS "sectionEn",
   pts.category_vi AS "categoryVi", pts.category_en AS "categoryEn"
   FROM activity_published_points_v pts JOIN "Activity" a ON a.activity_id=pts.activity_id
   WHERE a.status IN ('published','ongoing','completed') AND pts.base_points IS NOT NULL AND pts.criterion_id IS NOT NULL AND pts.criterion_name IS NOT NULL
   ORDER BY "sectionCode",value`);
  return rows;
 }

	async list(userId: string, filters: DiscoveryFilters, activityId?: string, paging?: { offset: number; limit: number }): Promise<ActivityDiscoverySummary[]> {
        if (filters.facultyId) { const check=await this.pool.query('SELECT 1 FROM "Faculty" WHERE faculty_id=$1',[filters.facultyId]); if (!check.rowCount) throw new InvalidDiscoveryFilter('facultyId','Unknown faculty'); }
        if (filters.campusId) { const check=await this.pool.query('SELECT 1 FROM "Campus" WHERE campus_id=$1::int',[filters.campusId]); if (!check.rowCount) throw new InvalidDiscoveryFilter('campusId','Unknown campus'); }
        if (filters.termId) { const check=await this.pool.query('SELECT 1 FROM "Term" WHERE term_id=$1::int',[filters.termId]); if (!check.rowCount) throw new InvalidDiscoveryFilter('termId','Unknown term'); }
        if (filters.scoreCriterionId?.length) { const check=await this.pool.query('SELECT criterion_id::text FROM "ScoreCriterion" WHERE criterion_id = ANY($1::bigint[])',[filters.scoreCriterionId]); if ((check.rowCount ?? 0) < filters.scoreCriterionId.length) throw new InvalidDiscoveryFilter('scoreCriterionId','Unknown score criterion'); }
        const values: unknown[] = [userId];
        const where = [activityId
          ? "(a.status IN ('published','ongoing','completed') OR (a.status='cancelled' AND EXISTS (SELECT 1 FROM \"AuditLog\" al WHERE al.entity_type='activity' AND al.entity_id=a.activity_id AND al.action='publish')))"
          : "a.status IN ('published','ongoing','completed')"];
        const add = (value: unknown, expression: (n:number)=>string) => { values.push(value); where.push(expression(values.length)); };
        if (activityId) add(activityId, n => `a.activity_id=$${n}`);
         if (filters.q) add(likePattern(filters.q), n => `(discovery_fold(a.title) LIKE discovery_fold($${n}) ESCAPE '\\' OR discovery_fold(o.name) LIKE discovery_fold($${n}) ESCAPE '\\' OR EXISTS (SELECT 1 FROM "ActivitySchedule" search_session WHERE search_session.activity_id=a.activity_id AND discovery_fold(search_session.location) LIKE discovery_fold($${n}) ESCAPE '\\'))`);
        if (filters.category) add(filters.category, n => `(c.name=$${n} OR c.category_id::text=$${n})`);
        if (filters.semester) add(filters.semester, n => `(sem.semester_id::text=$${n} OR sem.quarter_academic_year=$${n} OR sem2.semester_id::text=$${n} OR sem2.quarter_academic_year=$${n})`);
        if (filters.facultyId) add(filters.facultyId, n => `NOT EXISTS (SELECT 1 FROM "ActivityEligibility" ae WHERE ae.activity_id=a.activity_id AND ae.faculty_id<>$${n}) OR EXISTS (SELECT 1 FROM "ActivityEligibility" ae WHERE ae.activity_id=a.activity_id AND ae.faculty_id=$${n})`);
        if (filters.date) add(filters.date, n => `EXISTS (SELECT 1 FROM "ActivitySchedule" d WHERE d.activity_id=a.activity_id AND (d.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=$${n}::date)`);
         if (filters.location) add(likePattern(filters.location), n => `EXISTS (SELECT 1 FROM "ActivitySchedule" l WHERE l.activity_id=a.activity_id AND discovery_fold(l.location) LIKE discovery_fold($${n}) ESCAPE '\\')`);
        if (filters.campusId) add(filters.campusId, n => `EXISTS (SELECT 1 FROM "ActivitySchedule" cs JOIN "Room" crm ON crm.room_id=cs.room_id JOIN "Building" cbd ON cbd.building_id=crm.building_id WHERE cs.activity_id=a.activity_id AND cbd.campus_id=$${n}::int)`);
        if (filters.termId) add(filters.termId, n => `EXISTS (SELECT 1 FROM "ActivitySchedule" ts JOIN "Term" tt ON tt.term_id=$${n}::int WHERE ts.activity_id=a.activity_id AND (ts.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN tt.start_date AND COALESCE(tt.end_date,'infinity'::date))`);
        if (filters.topic?.length) add(filters.topic, n => `a.topic = ANY($${n}::text[])`);
        if (filters.scoreCriterionId?.length) add(filters.scoreCriterionId, n => `EXISTS (SELECT 1 FROM activity_published_points_v pts WHERE pts.activity_id=a.activity_id AND pts.criterion_id = ANY($${n}::text[]))`);
        const having = filters.registrationStatus?.length ? ` HAVING CASE WHEN a.registration_opens_at > now() THEN 'upcoming' WHEN a.registration_closes_at <= now() THEN 'closed' WHEN NOT EXISTS (SELECT 1 FROM "ActivitySchedule" available_session WHERE available_session.activity_id = a.activity_id AND (available_session.capacity IS NULL OR (SELECT count(DISTINCT rs.registration_id) FROM "RegistrationSession" rs JOIN "Registration" session_registration ON session_registration.registration_id = rs.registration_id WHERE rs.schedule_id = available_session.schedule_id AND session_registration.status = 'confirmed') < available_session.capacity)) THEN 'full' ELSE 'open' END = ANY($${values.push(filters.registrationStatus)}::text[])` : '';
        const sql = `${BASE_SELECT} WHERE ${where.map(x=>`(${x})`).join(' AND ')} GROUP BY a.activity_id,c.name,o.name,sem.semester_id,sem2.semester_id,mine.registration_id,mine.status,mine.queue_sequence,viewer.user_id${having} ORDER BY CASE WHEN COALESCE(bool_or(COALESCE((to_jsonb(s)->>'is_mandatory')::boolean, false)), false) AND (max(s.ends_at) IS NULL OR max(s.ends_at) >= now()) THEN 0 ELSE 1 END, ${UPCOMING_FIRST}, lower(a.title), a.activity_id${paging ? ` LIMIT ${Math.trunc(paging.limit)} OFFSET ${Math.trunc(paging.offset)}` : ''}`;
        const { rows } = await this.pool.query<SummaryRow>(sql, values);
        return rows.map(summary);
    }

	async get(userId: string, activityId: string, locale: NameLocale = 'vi'): Promise<ActivityDiscoveryDetail | null> {
		const list = await this.list(userId, {}, activityId);
		const item = list.find((row) => row.id === activityId);
		if (!item) return null;
		const [{ rows: activities }, { rows: sessions }, { rows: eligibleFaculties }, { rows: announcements }, { rows: eligiblePrograms }] = await Promise.all([
			this.pool.query<any>(`SELECT a.description, a.description_doc, a.eligibility_notes, a.min_attended_sessions,
				COALESCE((SELECT array_agg(y.enrollment_year ORDER BY y.enrollment_year) FROM "ActivityEligibleYear" y WHERE y.activity_id=a.activity_id), ARRAY[]::int[]) AS eligible_years,
				(to_jsonb(a)->>'cancellation_deadline')::timestamptz AS cancellation_deadline,
				sem.starts_at::timestamptz AS semester_starts_at, sem.ends_at::timestamptz AS semester_ends_at,
				sem2.semester_id AS second_semester_id, sem2.quarter_academic_year AS second_semester_name, sem2.starts_at AS second_semester_starts_at, sem2.ends_at AS second_semester_ends_at,
				scoresem.semester_id AS scoring_semester_id, scoresem.quarter_academic_year AS scoring_semester_name
				FROM "Activity" a JOIN "Semester" sem ON sem.semester_id=a.semester_id
				LEFT JOIN "Semester" sem2 ON sem2.semester_id=a.second_semester_id LEFT JOIN "Semester" scoresem ON scoresem.semester_id=a.scoring_semester_id
				WHERE a.activity_id=$1 AND (a.status IN ('published','ongoing','completed') OR (a.status='cancelled' AND EXISTS (SELECT 1 FROM "AuditLog" al WHERE al.entity_type='activity' AND al.entity_id=a.activity_id AND al.action='publish')))`, [activityId]),
			this.pool.query<any>(`SELECT s.schedule_id::text AS id, s.starts_at, s.ends_at, s.location, s.access_mode, s.access_link, s.capacity, COALESCE((to_jsonb(s)->>'is_mandatory')::boolean, false) AS is_mandatory, ${SESSION_ROOM_COLUMNS},
				count(DISTINCT r.registration_id) FILTER (WHERE r.status='confirmed')::int AS confirmed_count FROM "ActivitySchedule" s LEFT JOIN "Registration" r ON r.activity_id=s.activity_id AND r.status='confirmed' ${SESSION_ROOM_JOINS} WHERE s.activity_id=$1 GROUP BY s.schedule_id, srm.room_id, sbd.building_id, scp.campus_id ORDER BY s.starts_at`, [activityId]),
			this.pool.query<any>(`SELECT f.faculty_id AS id, f.name FROM "ActivityEligibility" e JOIN "Faculty" f ON f.faculty_id=e.faculty_id WHERE e.activity_id=$1 ORDER BY f.name`, [activityId]),
			this.pool.query<any>(`SELECT announcement_id::text AS id,title,body,published_at FROM "ActivityAnnouncement" WHERE activity_id=$1 AND published_at<=now() ORDER BY published_at DESC,announcement_id DESC`, [activityId]),
			this.pool.query<any>(`SELECT p.program_id::text AS id, p.code, p.name_vi, p.name_en FROM "ActivityEligibleProgram" e JOIN "Program" p ON p.program_id=e.program_id WHERE e.activity_id=$1 ORDER BY p.code`, [activityId])
		]);
		const activity = activities[0];
		if (!activity) return null;
		const facultyResult = await this.pool.query<{ faculty_id: string | null, enrollment_year: number | null, program_id: string | null }>(`SELECT faculty_id,(to_jsonb(s)->>'enrollment_year')::int AS enrollment_year,(to_jsonb(s)->>'program_id') AS program_id FROM "Student" s WHERE user_id=$1`, [userId]);
		const studentFaculty = facultyResult.rows[0]?.faculty_id;
        const studentYear = facultyResult.rows[0]?.enrollment_year;
		const eligibles = eligibleFaculties.map((f: any) => ({ id: f.id, name: f.name }));
		const programs = eligiblePrograms.map((p: any) => ({ id: p.id, name: localizedName({ vi: p.name_vi, en: p.name_en }, locale, p.code) }));
		const studentProgram = facultyResult.rows[0]?.program_id ?? null;
		// specs/011: the scoring term of this student, from the first session date (Vietnam day), program and faculty.
		let scoring: Pick<ActivityDiscoveryDetail, 'scoringTerm' | 'scoringTermReason'> = { scoringTerm: null, scoringTermReason: null };
		if (facultyResult.rows[0] && sessions.length > 0) {
			const data = await ReferenceDataRepository.readResolutionData(this.pool);
			const first = sessions.reduce((min: Date, x: any) => (x.starts_at < min ? x.starts_at : min), sessions[0].starts_at);
			const found = resolveScoringTerm(data, vnDay(first), { programId: studentProgram, facultyId: studentFaculty ?? null });
			scoring = found.term ? {
				scoringTerm: {
					termId: found.term.term.termId!, code: found.term.term.code, type: found.term.term.type,
					...termNames(data.termNames[`${found.term.calendar.calendarId}/${found.term.term.code}`], locale, found.term.term.code),
					calendarCode: found.term.calendar.code, academicYearCode: found.term.calendar.academicYearCode,
					startDate: found.term.term.startDate, endDate: found.term.term.endDate, endDateConfirmed: found.term.term.endDateConfirmed
				}, scoringTermReason: null
			} : { scoringTerm: null, scoringTermReason: found.reason };
		}
		return {
			...item, description: activity.description, descriptionDoc: activity.description_doc ?? (activity.description ? textToDoc(activity.description) : null), eligibilityNotes: activity.eligibility_notes,
			eligibleFaculties: eligibles, eligible: studentFaculty == null ? null : (eligibles.length === 0 || eligibles.some((f: any) => f.id === studentFaculty))
				&& (activity.eligible_years.length === 0 || (studentYear != null && activity.eligible_years.includes(studentYear)))
				&& (programs.length === 0 || (studentProgram !== null && programs.some((p: any) => p.id === studentProgram))),
			eligiblePrograms: programs, ...scoring,
            eligibleEnrollmentYears: activity.eligible_years,
			sessions: sessions.map((s: any) => ({ id: s.id, startsAt: s.starts_at.toISOString(), endsAt: s.ends_at.toISOString(), location: s.location, capacity: s.capacity, confirmedCount: Number(s.confirmed_count), accessMode:s.access_mode,accessLink:s.access_link, mandatory:Boolean(s.is_mandatory), roomId: s.room_id ?? null, room: sessionRoom(s, locale) })),
			minAttendedSessions: activity.min_attended_sessions, cancellationDeadline: activity.cancellation_deadline?.toISOString() ?? null,
			waitlistAvailable: item.waitlistEnabled && item.registrationState === 'full' && sessions.length === 1,
			semester: { ...item.semester, startsAt: activity.semester_starts_at.toISOString(), endsAt: activity.semester_ends_at.toISOString() },
			semesters:[{...item.semester,startsAt:activity.semester_starts_at.toISOString(),endsAt:activity.semester_ends_at.toISOString()}, ...(activity.second_semester_id===null?[]:[{id:Number(activity.second_semester_id),name:activity.second_semester_name,startsAt:activity.second_semester_starts_at.toISOString(),endsAt:activity.second_semester_ends_at.toISOString()}])],
			scoringSemester:activity.scoring_semester_id===null?null:{id:Number(activity.scoring_semester_id),name:activity.scoring_semester_name},
			announcements: announcements.map((a:any)=>({id:a.id,title:a.title,body:a.body,publishedAt:a.published_at.toISOString()}))
		};
	}

	async listFollowed(userId: string): Promise<ActivityDiscoverySummary[]> {
		const { rows } = await this.pool.query<SummaryRow>(`${BASE_SELECT} JOIN "ActivityFollow" mine_follow ON mine_follow.activity_id=a.activity_id AND mine_follow.user_id=$1 WHERE (a.status IN ('published','ongoing','completed') OR (a.status='cancelled' AND EXISTS (SELECT 1 FROM "AuditLog" al WHERE al.entity_type='activity' AND al.entity_id=a.activity_id AND al.action='publish'))) GROUP BY a.activity_id,c.name,o.name,sem.semester_id,sem2.semester_id,mine.registration_id,mine.status,mine.queue_sequence,mine_follow.followed_at,viewer.user_id ORDER BY mine_follow.followed_at DESC`, [userId]);
		return rows.map(summary);
	}

	async setFollow(userId: string, activityId: string, followed: boolean): Promise<boolean> {
		if (followed) {
			const { rowCount } = await this.pool.query(`INSERT INTO "ActivityFollow" (user_id, activity_id) SELECT $1, a.activity_id FROM "Activity" a JOIN "Student" st ON st.user_id=$1 WHERE a.activity_id=$2 AND a.status='published' AND a.registration_closes_at>now() ON CONFLICT (user_id,activity_id) DO NOTHING`, [userId, activityId]);
			if (rowCount === 0) {
				const { rows } = await this.pool.query('SELECT 1 FROM "Activity" a JOIN "Student" st ON st.user_id=$2 WHERE a.activity_id=$1 AND a.status=\'published\' AND a.registration_closes_at>now()', [activityId,userId]);
				return rows.length > 0;
			}
			return true;
		}
		await this.pool.query('DELETE FROM "ActivityFollow" WHERE user_id=$1 AND activity_id=$2', [userId, activityId]);
		return true;
	}
    async followerIds(activityId:string):Promise<string[]> {
        const {rows}=await this.pool.query<{user_id:string}>(`SELECT user_id FROM "ActivityFollow" WHERE activity_id=$1 ORDER BY user_id`,[activityId]);
        return rows.map(r=>r.user_id);
    }

}

function termNames(names: { nameVi: string, nameEn: string } | undefined, locale: NameLocale, code: string): { nameVi: string, nameEn: string, name: string } {
	const nameVi = names?.nameVi ?? code, nameEn = names?.nameEn ?? code;
	return { nameVi, nameEn, name: localizedName({ vi: nameVi, en: nameEn }, locale, code) };
}
