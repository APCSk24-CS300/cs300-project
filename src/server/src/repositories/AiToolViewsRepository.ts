import type { Pool } from 'pg';
import type { OwnedTrainingPolicyScoreService } from '../services/OwnedTrainingPolicyScore.ts';
import { Function7Error } from '../services/Function7Access.ts';

/**
 * Filters for an activity search. `userId` and `facultyId` come from the verified identity, never from the model.
 * Activities the user already holds a live registration for (pending, confirmed or waitlisted) are left out.
 */
export interface ActivitySearch {
	userId: string,
	facultyId: string | null,
	query: string | null,
	category: string | null,
	openOnly: boolean,
	limit: number,
	ranking?: boolean   // rank the rows for the student (category_id and training_section_key come with every search, migration 026)
}

/** One activity looked up by id, before the eligibility check (check_registration, get_activity). */
export type ActivityByIdRow = ActivityRow & { faculty_ids: string[] | null, eligibility_notes: string | null };

/** One booked session with its activity (ai_my_schedule_v). */
export interface ScheduleRow {
	activity_id: string,
	activity_title: string | null,
	category: string | null,
	starts_at: Date,
	ends_at: Date,
	location: string | null
}

/** One verified participation (ai_my_participation_v, migration 054). */
export interface ParticipationRow {
	activity_id: string,
	activity_title: string,
	category: string | null,
	result: 'verified' | 'invalidated',
	verified_at: Date | null,
	invalidated_at: Date | null
}

/** One of the user's own requests: kind, status and dates only (ai_my_request_v, migration 054). */
export interface RequestRow {
	kind: string,
	status: string,
	semester_id: string | null,
	activity_title: string | null,
	submitted_at: Date | null,
	withdrawn_at: Date | null
}

/** One training-policy section (ai_training_section_v). */
export interface PolicySectionLookupRow {
	policy_key: string,
	section_key: string,
	category: number,
	category_title: string | null,
	title: string,
	summary: string | null,
	rules: unknown
}

/** The student's own score for one category, with its sections (same numbers as their training score page). */
export interface CategoryScoreRow {
	category: number,
	label: string | null,
	maximum: string | null,
	points: string | null,
	missing: string | null,
	sections: { section_key: string, points: string | null }[]
}

/** One activity as the assistant may see it (public fields of ai_activity_public_v). */
export interface ActivityRow {
	activity_id: string,
	title: string,
	category: string,
	organization: string,
	description: string | null,
	registration_opens_at: string | null,
	registration_closes_at: string | null,
	seats_left: number | null,
	schedule: unknown,
	category_id?: number | null,           // absent on a database without migration 026
	training_section_key?: string | null   // absent without migration 026: section of the published scoring rule, else the
	                                       // confirmed section, e.g. '2.3'; null when neither (migrations 026, 039, 042)
}

/** One of the user's own registrations. Contains no user id (FR-013). */
export interface RegistrationRow {
	activity_title: string,
	status: string,
	registered_at: string | null,
	confirmed_at: string | null,
	sessions_attended: number,
	sessions_total: number
}

/** One session the user is booked into (ai_my_booked_session_v, migration 010). */
export interface BookedSessionRow {
	activity_id: string,
	starts_at: Date,
	ends_at: Date
}

/** Read-only data behind the assistant's lookups (specs/003 design 6.2). */
export interface ToolDataStore {
	searchActivities(search: ActivitySearch): Promise<ActivityRow[]>,
	myRegistrations(userId: string, status: string | null, limit: number): Promise<RegistrationRow[]>,
	myBookedSessions(userId: string): Promise<BookedSessionRow[]>,
	myTrainingScore?(userId: string, semesterId?: string): Promise<{ semester_id: string | null; status: string; total: number | null }>,
	/**
	 * The user's preferred categories: the ones they chose ("UserInterest", ai_my_interest_v) and the ones they have
	 * verified participation in at least PREFERENCE_MIN_PARTICIPATIONS times (ai_my_participated_category_v, migration 027).
	 */
	myInterestCategoryIds(userId: string): Promise<number[]>,
	/** The manager's own activities with registration counts, never student names (ai_managed_activity_v, US6). */
	myManagedActivities?(managerUserId: string, activityId: string | null, limit: number): Promise<ManagedActivityRow[]>,
	/** One published activity by id, whatever the faculty (the caller checks eligibility against faculty_ids). */
	activityById?(activityId: string): Promise<ActivityByIdRow | null>,
	/** The user's latest registration status for one activity, or null. */
	myRegistrationStatus?(userId: string, activityId: string): Promise<string | null>,
	mySchedule?(userId: string, from: Date, to: Date, limit: number): Promise<ScheduleRow[]>,
	myParticipations?(userId: string, limit: number): Promise<ParticipationRow[]>,
	myRequests?(userId: string, status: string | null, limit: number): Promise<RequestRow[]>,
	myScoreBySection?(userId: string, semesterId?: string): Promise<{ semester_id: string | null, status: string, categories: CategoryScoreRow[] }>,
	/** The section and its subsections: "2" gives 2.1, 2.2 and 2.3; "2.3" gives 2.3 and below. */
	policySection?(sectionKey: string): Promise<PolicySectionLookupRow[]>,
	serviceLinks?(query: string | null, limit: number): Promise<{ name: string, url: string }[]>,
	activityCategories?(): Promise<string[]>
}

/** One activity the manager manages: totals only (FR-011). */
export interface ManagedActivityRow {
	activity_id: string,
	title: string,
	status: string,
	confirmed: number,
	pending: number,
	waitlisted: number
}

/** Verified participations in a category after which it counts as a preference (the note's per-category threshold). */
export const PREFERENCE_MIN_PARTICIPATIONS = 2;

// Escape LIKE wildcards so the model's text is matched literally.
function likePattern(text: string): string {
	return `%${text.replace(/[\\%_]/g, c => `\\${c}`)}%`;
}

/**
 * ToolDataStore over the ai_*_v views, connected as the ai_gateway role (read-only views only).
 * Every query is fixed and parameterized; nothing from the model is put into SQL text.
 */
export class AiToolViewsRepository implements ToolDataStore {
	private readonly pool: Pool;

	constructor(pool: Pool, private readonly scores?: OwnedTrainingPolicyScoreService) {
		this.pool = pool;
	}

	async myTrainingScore(userId: string, semesterId?: string) {
		const unavailable = { semester_id:semesterId ?? null,status:'unavailable',total:null };
		if (!this.scores) return unavailable;
		try {
			const score = semesterId ? (await this.scores.read(userId,semesterId)).summary : await this.scores.current(userId);
			return score ? { semester_id:score.semesterId,status:score.status,total:score.total } : unavailable;
		} catch (error) {
			if (error instanceof Function7Error && [401,403,404].includes(error.status)) return unavailable;
			throw error;
		}
	}

	async searchActivities(s: ActivitySearch): Promise<ActivityRow[]> {
		// Every search returns the section too, so the model can tell activities that count toward no section (migration 026).
		try {
			return await this.activities(s, ', category_id, training_section_key');
		} catch (err) {
			// Database without migration 026: search without ranking rather than fail the question.
			if ((err as { code?: string }).code !== '42703') throw err;
			console.error('search_activities: run migration 026 to rank results by missing points and interests');
			return this.activities(s, '');
		}
	}

	// `columns` is one of the fixed strings above, never text from the model.
	private async activities(s: ActivitySearch, columns: string): Promise<ActivityRow[]> {
		const { rows } = await this.pool.query(
			`SELECT activity_id, title, category, organization, left(description, 300) AS description,
			        registration_opens_at, registration_closes_at, seats_left, schedule${columns}
			 FROM ai_activity_public_v
			 WHERE (faculty_ids IS NULL OR $1::text = ANY (faculty_ids))
			   AND ($2::text IS NULL OR title ILIKE $2 OR description ILIKE $2 OR category ILIKE $2)
			   AND ($3::text IS NULL OR category ILIKE $3)
			   AND (NOT $4::boolean OR (
			        (registration_opens_at IS NULL OR registration_opens_at <= now())
			        AND (registration_closes_at IS NULL OR registration_closes_at > now())
			        AND (seats_left IS NULL OR seats_left > 0)))
			   AND NOT EXISTS (
			        SELECT 1 FROM ai_my_registration_v m
			        WHERE m.user_id = $6 AND m.activity_id = ai_activity_public_v.activity_id
			          AND m.status IN ('pending_approval', 'confirmed', 'waitlisted'))
			 ORDER BY registration_closes_at NULLS LAST, title
			 LIMIT $5`,
			[s.facultyId, s.query ? likePattern(s.query) : null, s.category ? likePattern(s.category) : null,
			 s.openOnly, s.limit, s.userId]);
		return rows;
	}

	async myInterestCategoryIds(userId: string): Promise<number[]> {
		try {
			const { rows } = await this.pool.query<{ category_id: number }>(
				`SELECT category_id::int AS category_id FROM ai_my_interest_v WHERE user_id = $1
				 UNION
				 SELECT category_id::int FROM ai_my_participated_category_v WHERE user_id = $1 AND participations >= $2`,
				[userId, PREFERENCE_MIN_PARTICIPATIONS]);
			return rows.map(r => r.category_id);
		} catch (err) {
			if ((err as { code?: string }).code !== '42P01') throw err;
		}
		// A database without migration 027 (or 026): fall back to the chosen interests, then to none, rather than fail.
		console.error('search_activities: run migrations 026 and 027 to rank results by preferences');
		try {
			const { rows } = await this.pool.query<{ category_id: number }>(
				'SELECT category_id::int AS category_id FROM ai_my_interest_v WHERE user_id = $1', [userId]);
			return rows.map(r => r.category_id);
		} catch (err) {
			if ((err as { code?: string }).code !== '42P01') throw err;
			return [];
		}
	}

	async myBookedSessions(userId: string): Promise<BookedSessionRow[]> {
		const { rows } = await this.pool.query(
			`SELECT activity_id, starts_at, ends_at FROM ai_my_booked_session_v WHERE user_id = $1`,
			[userId]);
		return rows;
	}

	async activityById(activityId: string): Promise<ActivityByIdRow | null> {
		const { rows } = await this.pool.query(
			`SELECT activity_id, title, category, organization, left(description, 300) AS description, eligibility_notes,
			        registration_opens_at, registration_closes_at, seats_left, schedule, faculty_ids,
			        to_jsonb(v)->>'training_section_key' AS training_section_key
			 FROM ai_activity_public_v v WHERE activity_id = $1`,
			[activityId]);
		return rows[0] ?? null;
	}

	async myRegistrationStatus(userId: string, activityId: string): Promise<string | null> {
		const { rows } = await this.pool.query<{ status: string }>(
			`SELECT status FROM ai_my_registration_v WHERE user_id = $1 AND activity_id = $2
			 ORDER BY registered_at DESC NULLS LAST LIMIT 1`,
			[userId, activityId]);
		return rows[0]?.status ?? null;
	}

	async mySchedule(userId: string, from: Date, to: Date, limit: number): Promise<ScheduleRow[]> {
		const { rows } = await this.pool.query(
			`SELECT s.activity_id, r.activity_title, s.category, s.starts_at, s.ends_at, s.location
			 FROM ai_my_schedule_v s
			 LEFT JOIN LATERAL (SELECT activity_title FROM ai_my_registration_v m
			                    WHERE m.user_id = s.user_id AND m.activity_id = s.activity_id LIMIT 1) r ON TRUE
			 WHERE s.user_id = $1 AND s.ends_at >= $2 AND s.starts_at < $3
			 ORDER BY s.starts_at LIMIT $4`,
			[userId, from, to, limit]);
		return rows;
	}

	async myParticipations(userId: string, limit: number): Promise<ParticipationRow[]> {
		const { rows } = await this.pool.query(
			`SELECT activity_id, activity_title, category, result, verified_at, invalidated_at
			 FROM ai_my_participation_v WHERE user_id = $1
			 ORDER BY verified_at DESC NULLS LAST LIMIT $2`,
			[userId, limit]);
		return rows;
	}

	async myRequests(userId: string, status: string | null, limit: number): Promise<RequestRow[]> {
		const { rows } = await this.pool.query(
			`SELECT kind, status, semester_id::text AS semester_id, activity_title, submitted_at, withdrawn_at
			 FROM ai_my_request_v WHERE user_id = $1 AND ($2::text IS NULL OR status = $2)
			 ORDER BY submitted_at DESC NULLS LAST LIMIT $3`,
			[userId, status, limit]);
		return rows;
	}

	async myScoreBySection(userId: string, semesterId?: string) {
		const unavailable = { semester_id: semesterId ?? null, status: 'unavailable', categories: [] as CategoryScoreRow[] };
		if (!this.scores) return unavailable;
		try {
			const summary = semesterId ? (await this.scores.read(userId, semesterId)).summary : await this.scores.current(userId);
			if (!summary) return unavailable;
			const categories = (summary.categories ?? []).map(c => {
				const points = c.effectivePoints ?? null, maximum = c.maximum === null || c.maximum === undefined ? null : String(c.maximum);
				const missing = points !== null && maximum !== null ? String(Math.max(0, Number(maximum) - Number(points))) : null;
				return { category: c.category, label: (c as { label?: string }).label ?? null, maximum, points, missing,
					sections: (c.sections ?? []).map(s => ({ section_key: s.sectionKey, points: s.effectivePoints ?? null })) };
			});
			return { semester_id: summary.semesterId, status: summary.status, categories };
		} catch (error) {
			if (error instanceof Function7Error && [401, 403, 404].includes(error.status)) return unavailable;
			throw error;
		}
	}

	async policySection(sectionKey: string): Promise<PolicySectionLookupRow[]> {
		const { rows } = await this.pool.query(
			`SELECT policy_key, section_key, category::int AS category, to_jsonb(v)->>'category_title' AS category_title,
			        title, summary, rules
			 FROM ai_training_section_v v
			 WHERE section_key = $1 OR section_key LIKE $1 || '.%'
			 ORDER BY string_to_array(section_key, '.')::int[] LIMIT 30`,
			[sectionKey]);
		return rows;
	}

	async serviceLinks(query: string | null, limit: number): Promise<{ name: string, url: string }[]> {
		const { rows } = await this.pool.query<{ name: string, url: string }>(
			`SELECT name, url FROM ai_service_link_v WHERE $1::text IS NULL OR name ILIKE $1 ORDER BY name LIMIT $2`,
			[query ? likePattern(query) : null, limit]);
		return rows;
	}

	async activityCategories(): Promise<string[]> {
		const { rows } = await this.pool.query<{ category: string }>(
			`SELECT DISTINCT category FROM ai_activity_public_v WHERE category IS NOT NULL ORDER BY category LIMIT 50`);
		return rows.map(r => r.category);
	}

	async myManagedActivities(managerUserId: string, activityId: string | null, limit: number): Promise<ManagedActivityRow[]> {
		const { rows } = await this.pool.query(
			`SELECT activity_id, title, status, confirmed::int AS confirmed, pending::int AS pending, waitlisted::int AS waitlisted
			 FROM ai_managed_activity_v
			 WHERE manager_user_id = $1 AND ($2::text IS NULL OR activity_id = $2)
			 ORDER BY title LIMIT $3`,
			[managerUserId, activityId, limit]);
		return rows;
	}

	async myRegistrations(userId: string, status: string | null, limit: number): Promise<RegistrationRow[]> {
		const { rows } = await this.pool.query(
			`SELECT activity_title, status, registered_at, confirmed_at,
			        sessions_attended::int AS sessions_attended, sessions_total::int AS sessions_total
			 FROM ai_my_registration_v
			 WHERE user_id = $1 AND ($2::text IS NULL OR status = $2)
			 ORDER BY registered_at DESC NULLS LAST
			 LIMIT $3`,
			[userId, status, limit]);
		return rows;
	}
}
