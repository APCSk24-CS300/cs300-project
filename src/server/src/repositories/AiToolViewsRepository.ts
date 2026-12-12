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
	limit: number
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
	schedule: unknown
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
	myTrainingScore?(userId: string, semesterId?: string): Promise<{ semester_id: string | null; status: string; total: number | null }>
}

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
		const { rows } = await this.pool.query(
			`SELECT activity_id, title, category, organization, left(description, 300) AS description,
			        registration_opens_at, registration_closes_at, seats_left, schedule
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

	async myBookedSessions(userId: string): Promise<BookedSessionRow[]> {
		const { rows } = await this.pool.query(
			`SELECT activity_id, starts_at, ends_at FROM ai_my_booked_session_v WHERE user_id = $1`,
			[userId]);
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
