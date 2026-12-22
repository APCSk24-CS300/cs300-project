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
	myManagedActivities?(managerUserId: string, activityId: string | null, limit: number): Promise<ManagedActivityRow[]>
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
