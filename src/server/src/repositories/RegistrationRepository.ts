import type { Pool, PoolClient } from 'pg';
import type {
	ActivityRecord, ActivityStatus, BookedSession, ManagedRegistrationRecord, RegistrationRecord, RegistrationStatus,
	RegistrationStore, RegistrationTx, SessionRecord, StudentRecord
} from '../types/Registration.ts';
import { DuplicateRegistrationError } from '../types/Registration.ts';

/** Anything that runs a query: the pool for reads, a checked-out client inside a transaction. */
type Queryable = Pick<Pool, 'query'> | PoolClient;

interface ActivityRow {
	activity_id: string, title: string, description: string | null, eligibility_notes: string | null, eligible_years:number[],
	category: string, organization: string, status: ActivityStatus, was_published:boolean, capacity: number | null,
	registration_opens_at: Date, registration_closes_at: Date, waitlist_enabled: boolean,
	cancellation_deadline: Date | null, min_attended_sessions: number | null,
	confirmed_count: number, waitlisted_count: number, cancelled_count: number
}

interface SessionRow {
	id: string, activity_id: string, starts_at: Date, ends_at: Date, location: string | null, capacity: number | null, confirmed_count: number
}

interface RegistrationRow {
	id: string, activity_id: string, user_id: string, attempt_number: number, status: RegistrationStatus,
	registered_at: Date, waitlisted_at: Date | null, confirmed_at: Date | null,
	queue_sequence: string | null, queue_position: number | null, session_ids: string[]
}

interface StudentRow {
	user_id: string, full_name: string, email: string, faculty_id: string, faculty_name: string, enrollment_year: number, program_id?: string | null
}

const ACTIVITY_SELECT = `
	SELECT a.activity_id, a.title, a.description, a.eligibility_notes,
	       COALESCE((SELECT array_agg(y.enrollment_year ORDER BY y.enrollment_year) FROM "ActivityEligibleYear" y WHERE y.activity_id=a.activity_id), ARRAY[]::int[]) AS eligible_years, c.name AS category, o.name AS organization,
	       a.status, EXISTS(SELECT 1 FROM "AuditLog" al WHERE al.entity_type='activity' AND al.entity_id=a.activity_id AND al.action='publish') AS was_published,
	       a.capacity, a.registration_opens_at, a.registration_closes_at,
	       a.waitlist_enabled, a.cancellation_deadline, a.min_attended_sessions,
	       (SELECT count(*)::int FROM "Registration" r WHERE r.activity_id = a.activity_id AND r.status = 'confirmed') AS confirmed_count,
	       (SELECT count(*)::int FROM "Registration" r WHERE r.activity_id = a.activity_id AND r.status = 'waitlisted') AS waitlisted_count,
	       (SELECT count(*)::int FROM "Registration" r WHERE r.activity_id = a.activity_id AND r.status = 'cancelled') AS cancelled_count
	FROM "Activity" a
	JOIN "ActivityCategory" c ON c.category_id = a.category_id
	JOIN "Organization" o ON o.organization_id = a.organization_id`;

const REGISTRATION_SELECT = `
	SELECT r.registration_id::text AS id, r.activity_id, r.user_id, r.attempt_number, r.status,
	       r.registered_at, r.waitlisted_at, r.confirmed_at, r.queue_sequence::text AS queue_sequence,
	       CASE WHEN r.status = 'waitlisted' THEN (
	           SELECT count(*)::int FROM "Registration" w
	           WHERE w.activity_id = r.activity_id AND w.status = 'waitlisted' AND w.queue_sequence <= r.queue_sequence)
	       END AS queue_position,
	       COALESCE((SELECT array_agg(rs.schedule_id::text ORDER BY rs.schedule_id)
	                 FROM "RegistrationSession" rs WHERE rs.registration_id = r.registration_id), '{}') AS session_ids
	FROM "Registration" r`;

const STUDENT_SELECT = `
	SELECT s.user_id, u.full_name, u.email, s.faculty_id, f.name AS faculty_name, s.enrollment_year, s.program_id::text AS program_id
	FROM "Student" s
	JOIN "User" u ON u.user_id = s.user_id
	JOIN "Faculty" f ON f.faculty_id = s.faculty_id`;

function toRegistration(row: RegistrationRow): RegistrationRecord {
	return {
		id: row.id,
		activityId: row.activity_id,
		userId: row.user_id,
		attemptNumber: row.attempt_number,
		status: row.status,
		registeredAt: row.registered_at,
		waitlistedAt: row.waitlisted_at,
		confirmedAt: row.confirmed_at,
		queueSequence: row.queue_sequence === null ? null : Number(row.queue_sequence),
		queuePosition: row.queue_position,
		sessionIds: row.session_ids ?? []
	};
}

function toStudent(row: StudentRow): StudentRecord {
	return {
		userId: row.user_id, fullName: row.full_name, email: row.email,
		facultyId: row.faculty_id, facultyName: row.faculty_name, enrollmentYear: row.enrollment_year, programId: row.program_id ?? null
	};
}

function isUniqueViolation(err: unknown): boolean {
	return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
}

/** Loads activities by a WHERE clause and attaches their sessions and eligible faculties. */
async function loadActivities(db: Queryable, where: string, params: unknown[]): Promise<ActivityRecord[]> {
	const { rows } = await db.query<ActivityRow>(`${ACTIVITY_SELECT} ${where}`, params);
	if (rows.length === 0) return [];
	const ids = rows.map((r) => r.activity_id);
	const sessions = await db.query<SessionRow>(
		`SELECT s.schedule_id::text AS id, s.activity_id, s.starts_at, s.ends_at, s.location, s.capacity,
		        (SELECT count(*)::int FROM "RegistrationSession" rs
		         JOIN "Registration" r ON r.registration_id = rs.registration_id
		         WHERE rs.schedule_id = s.schedule_id AND r.status = 'confirmed') AS confirmed_count
		 FROM "ActivitySchedule" s WHERE s.activity_id = ANY($1::text[])
		 ORDER BY s.starts_at, s.schedule_id`, [ids]);
	const faculties = await db.query<{ activity_id: string, faculty_id: string, name: string }>(
		`SELECT e.activity_id, f.faculty_id, f.name
		 FROM "ActivityEligibility" e JOIN "Faculty" f ON f.faculty_id = e.faculty_id
		 WHERE e.activity_id = ANY($1::text[]) ORDER BY f.name`, [ids]);
	const programs = await db.query<{ activity_id: string, program_id: string, code: string }>(
		`SELECT e.activity_id, e.program_id::text AS program_id, p.code FROM "ActivityEligibleProgram" e JOIN "Program" p ON p.program_id = e.program_id
		 WHERE e.activity_id = ANY($1::text[]) ORDER BY p.code`, [ids]);

	return rows.map((row) => ({
		id: row.activity_id,
		title: row.title,
		description: row.description,
		eligibilityNotes: row.eligibility_notes, eligibleYears: row.eligible_years,
		category: row.category,
		organization: row.organization,
		status: row.status,
		wasPublished: row.was_published,
		capacity: row.capacity,
		registrationOpensAt: row.registration_opens_at,
		registrationClosesAt: row.registration_closes_at,
		waitlistEnabled: row.waitlist_enabled,
		cancellationDeadline: row.cancellation_deadline,
		minSessionsRequired: row.min_attended_sessions,
		confirmedCount: row.confirmed_count,
		waitlistedCount: row.waitlisted_count,
		cancelledCount: row.cancelled_count,
		sessions: sessions.rows.filter((s) => s.activity_id === row.activity_id).map((s): SessionRecord => ({
			id: s.id, startsAt: s.starts_at, endsAt: s.ends_at, location: s.location, capacity: s.capacity, confirmedCount: s.confirmed_count
		})),
		eligibleFaculties: faculties.rows.filter((f) => f.activity_id === row.activity_id).map((f) => ({ id: f.faculty_id, name: f.name })),
		eligiblePrograms: programs.rows.filter((p) => p.activity_id === row.activity_id).map((p) => ({ id: p.program_id, name: p.code }))
	}));
}

async function findStudent(db: Queryable, userId: string): Promise<StudentRecord | null> {
	const { rows } = await db.query<StudentRow>(`${STUDENT_SELECT} WHERE s.user_id = $1`, [userId]);
	return rows[0] ? toStudent(rows[0]) : null;
}

/**
 * UI-009: 'HK3' when every session of the activity falls (by its Vietnam date) inside a regular HK3 term of an active
 * calendar of one academic year, and the student's own program calendar for that year is active, has no HK3, and has no
 * regular term on those dates. Null when the student has no program, no calendar maps to them, the activity has no
 * sessions, or its sessions are not all in a semester 3: the guard refuses only a case it is sure about. The calendar
 * row is chosen like `calendarFor` (faculty row first). Dates decide, because `Semester` labels are calendar quarters.
 */
async function missingTerm(db: Queryable, activityId: string, userId: string): Promise<'HK3' | null> {
	const { rows } = await db.query<{ missing: boolean }>(
		`WITH days AS (
			SELECT DISTINCT (sch.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day
			FROM "ActivitySchedule" sch WHERE sch.activity_id = $1
		), span AS (
			SELECT min(y.academic_year_id) AS year_id
			FROM days JOIN "AcademicYear" y ON days.day BETWEEN y.start_date AND y.end_date
			HAVING count(DISTINCT y.academic_year_id) = 1 AND count(DISTINCT days.day) = (SELECT count(*) FROM days)
				AND bool_and(EXISTS (SELECT 1 FROM "Term" t JOIN "TermCalendar" c USING (calendar_id)
					WHERE c.is_active AND c.academic_year_id = y.academic_year_id AND t.code = 'HK3' AND t.type = 'regular'
						AND days.day BETWEEN t.start_date AND COALESCE(t.end_date, 'infinity'::date)))
		), mapping AS (
			SELECT pc.calendar_id
			FROM span
			JOIN "Student" st ON st.user_id = $2 AND st.program_id IS NOT NULL
			JOIN "ProgramCalendar" pc ON pc.program_id = st.program_id AND pc.academic_year_id = span.year_id
				AND (pc.faculty_id = st.faculty_id OR pc.faculty_id IS NULL)
			ORDER BY pc.faculty_id IS NULL
			LIMIT 1
		)
		SELECT NOT EXISTS (SELECT 1 FROM "Term" t WHERE t.calendar_id = m.calendar_id AND t.code = 'HK3')
			AND NOT EXISTS (SELECT 1 FROM "Term" t CROSS JOIN days WHERE t.calendar_id = m.calendar_id AND t.type = 'regular'
				AND days.day BETWEEN t.start_date AND COALESCE(t.end_date, 'infinity'::date)) AS missing
		FROM mapping m JOIN "TermCalendar" c ON c.calendar_id = m.calendar_id AND c.is_active`,
		[activityId, userId]);
	return rows[0]?.missing ? 'HK3' : null;
}

async function findRegistration(db: Queryable, registrationId: string): Promise<RegistrationRecord | null> {
	const { rows } = await db.query<RegistrationRow>(`${REGISTRATION_SELECT} WHERE r.registration_id = $1::bigint`, [registrationId]);
	return rows[0] ? toRegistration(rows[0]) : null;
}

/** `RegistrationTx` on one checked-out client, inside a transaction that holds the activity's row lock. */
class PgRegistrationTx implements RegistrationTx {
	private readonly client: PoolClient;
	private readonly activityId: string;

	constructor(client: PoolClient, activityId: string) {
		this.client = client;
		this.activityId = activityId;
	}

	missingTerm(userId: string): Promise<'HK3' | null> {
		return missingTerm(this.client, this.activityId, userId);
	}

	isManager(managerId: string): Promise<boolean> {
		return RegistrationRepository.hasScope(this.client,managerId,this.activityId);
	}

	async activity(): Promise<ActivityRecord | null> {
		return (await loadActivities(this.client, 'WHERE a.activity_id = $1', [this.activityId]))[0] ?? null;
	}

	student(userId: string): Promise<StudentRecord | null> {
		return findStudent(this.client, userId);
	}

	async activeRegistration(userId: string): Promise<RegistrationRecord | null> {
		const { rows } = await this.client.query<RegistrationRow>(
			`${REGISTRATION_SELECT} WHERE r.activity_id = $1 AND r.user_id = $2
			 AND r.status IN ('pending_approval', 'confirmed', 'waitlisted')`, [this.activityId, userId]);
		return rows[0] ? toRegistration(rows[0]) : null;
	}

	registration(registrationId: string): Promise<RegistrationRecord | null> {
		return findRegistration(this.client, registrationId);
	}

	async bookedSessions(userId: string): Promise<BookedSession[]> {
		// Sessions the student selected; an older registration without selections books all of its activity's sessions.
		const { rows } = await this.client.query<{ activity_id: string, title: string, starts_at: Date, ends_at: Date }>(
			`SELECT a.activity_id, a.title, s.starts_at, s.ends_at
			 FROM "Registration" r
			 JOIN "Activity" a ON a.activity_id = r.activity_id
			 JOIN "ActivitySchedule" s ON s.activity_id = r.activity_id
			 WHERE r.user_id = $1 AND r.status = 'confirmed' AND r.activity_id <> $2
			   AND (EXISTS (SELECT 1 FROM "RegistrationSession" rs WHERE rs.registration_id = r.registration_id AND rs.schedule_id = s.schedule_id)
			        OR NOT EXISTS (SELECT 1 FROM "RegistrationSession" rs WHERE rs.registration_id = r.registration_id))`,
			[userId, this.activityId]);
		return rows.map((r) => ({ activityId: r.activity_id, activityTitle: r.title, startsAt: r.starts_at, endsAt: r.ends_at }));
	}

	async insert(input: { userId: string, status: 'confirmed' | 'waitlisted', sessionIds: string[], at: Date }): Promise<RegistrationRecord> {
		const { rows } = await this.client.query<{ id: string }>(
			`INSERT INTO "Registration"
			     (activity_id, user_id, attempt_number, status, registered_at, waitlisted_at, queue_sequence, confirmed_at)
			 VALUES ($1, $2,
			     (SELECT COALESCE(MAX(attempt_number), 0) + 1 FROM "Registration" WHERE activity_id = $1 AND user_id = $2),
			     $3::text, $4::timestamptz,
			     CASE WHEN $3::text = 'waitlisted' THEN $4::timestamptz END,
			     CASE WHEN $3::text = 'waitlisted' THEN nextval('registration_queue_seq') END,
			     CASE WHEN $3::text = 'confirmed' THEN $4::timestamptz END)
			 RETURNING registration_id::text AS id`,
			[this.activityId, input.userId, input.status, input.at]);
		const id = rows[0]!.id;
		await this.linkSessions(id, input.sessionIds);
		if (input.status === 'confirmed') {
			await this.notify(input.userId, 'registration_confirmed',
				'Your activity registration is confirmed.', id);
		}
		return (await this.registration(id))!;
	}

	async cancel(registrationId: string, at: Date, decidedBy: string | null): Promise<RegistrationRecord> {
		await this.client.query(
			`UPDATE "Registration"
			 SET status = 'cancelled',
			     decided_at = $2::timestamptz,
			     decided_by_user_id = $3::text
			 WHERE registration_id = $1::bigint AND status = 'confirmed'`,
			[registrationId, at, decidedBy]);
		return (await this.registration(registrationId))!;
	}

	async remove(registrationId: string): Promise<void> {
		await this.client.query(`DELETE FROM "Registration" WHERE registration_id = $1::bigint AND status = 'waitlisted'`, [registrationId]);
	}

	async waitlisted(): Promise<RegistrationRecord[]> {
		const { rows } = await this.client.query<RegistrationRow>(
			`${REGISTRATION_SELECT} WHERE r.activity_id = $1 AND r.status = 'waitlisted' ORDER BY r.queue_sequence`, [this.activityId]);
		return rows.map(toRegistration);
	}

	async promote(registrationId: string, sessionIds: string[], at: Date): Promise<RegistrationRecord> {
		await this.client.query(
			`UPDATE "Registration" SET status = 'confirmed', confirmed_at = $2::timestamptz
			 WHERE registration_id = $1::bigint AND status = 'waitlisted'`, [registrationId, at]);
		await this.linkSessions(registrationId, sessionIds);
		return (await this.registration(registrationId))!;
	}

	async notify(userId: string, type: string, message: string, registrationId?: string): Promise<void> {
		const eventKey = registrationId ? `${type}:${registrationId}` : `${type}:${this.activityId}:${userId}`;
		const { rows } = await this.client.query<{ notification_id: string }>(
			`INSERT INTO "Notification"
			 (recipient_user_id, activity_id, event_key, target_type, target_id, type, message)
			 VALUES ($1, $2, $3, $4, $2, $5, $6)
			 ON CONFLICT (recipient_user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
			 RETURNING notification_id::text`,
			[userId, this.activityId, eventKey,
				type === 'waitlist_promoted' || type === 'registration.promoted' ? 'waiting_list'
				: type.includes('registration') ? 'registration' : 'activity',
				type, message]);
		if (!rows[0]) return;
		await this.client.query(
			`INSERT INTO "NotificationDelivery" (notification_id, channel) VALUES ($1::bigint, 'email')`, [rows[0]!.notification_id]);
	}

	async audit(entry: { actorUserId: string, registrationId: string, action: string, reason: string,
		before: RegistrationRecord | null, after: RegistrationRecord | null }): Promise<void> {
		await this.client.query(
			`INSERT INTO "AuditLog" (actor_user_id, entity_type, entity_id, action, reason, before_values, after_values)
			 VALUES ($1, 'Registration', $2, $3, $4, $5, $6)`,
			[entry.actorUserId, entry.registrationId, entry.action, entry.reason,
				entry.before ? JSON.stringify(entry.before) : null, entry.after ? JSON.stringify(entry.after) : null]);
	}

	private async linkSessions(registrationId: string, sessionIds: string[]): Promise<void> {
		if (sessionIds.length === 0) return;
		await this.client.query(
			`INSERT INTO "RegistrationSession" (registration_id, activity_id, schedule_id)
			 SELECT $1::bigint, $2, unnest($3::bigint[])
			 ON CONFLICT DO NOTHING`, [registrationId, this.activityId, sessionIds]);
	}
}

/**
 * `RegistrationStore` over "Activity", "ActivitySchedule", "ActivityEligibility", "ActivityManage", "Registration",
 * "RegistrationSession", "Notification", "NotificationDelivery" and "AuditLog" (src/db/schema.sql +
 * src/db/registration_schema.sql). Writes run in one transaction that first locks the activity row, so seat
 * counting, duplicates and FIFO promotion are serialized per activity (BR-REG-05, BR-REG-15).
 *
 * @example <caption>Usage</caption>
 * const service = new RegistrationService(new RegistrationRepository(DbConnection.pool));
 */
export class RegistrationRepository implements RegistrationStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	listActivities(statuses: ActivityStatus[]): Promise<ActivityRecord[]> {
		return loadActivities(this.pool, 'WHERE a.status = ANY($1::text[])', [statuses]);
	}

	/** An active OFFICE membership (D-055) manages every activity, like the office rule of Activity Management. */
	private static readonly OFFICE = `EXISTS (SELECT 1 FROM "OrganizationMember" om WHERE om.user_id = $1 AND om.scope_level = 'office'
		AND om.starts_at <= CURRENT_TIMESTAMP AND (om.ends_at IS NULL OR om.ends_at > CURRENT_TIMESTAMP))`;

	listManagedActivities(managerId: string): Promise<ActivityRecord[]> {
		return loadActivities(this.pool,
			`WHERE (EXISTS (SELECT 1 FROM "ActivityManage" m WHERE m.activity_id = a.activity_id AND m.user_id = $1) OR ${RegistrationRepository.OFFICE})`, [managerId]);
	}

	async findActivity(activityId: string): Promise<ActivityRecord | null> {
		return (await loadActivities(this.pool, 'WHERE a.activity_id = $1', [activityId]))[0] ?? null;
	}

	findStudent(userId: string): Promise<StudentRecord | null> {
		return findStudent(this.pool, userId);
	}

	missingTerm(activityId: string, userId: string): Promise<'HK3' | null> {
		return missingTerm(this.pool, activityId, userId);
	}

	isManager(managerId: string, activityId: string): Promise<boolean> {
		return RegistrationRepository.hasScope(this.pool,managerId,activityId);
	}

	static async hasScope(db: Queryable, managerId: string, activityId: string): Promise<boolean> {
		const { rows } = await db.query(
			`SELECT 1 WHERE EXISTS (SELECT 1 FROM "ActivityManage" WHERE user_id = $1 AND activity_id = $2) OR ${RegistrationRepository.OFFICE}`, [managerId, activityId]);
		return rows.length > 0;
	}

	findRegistration(registrationId: string): Promise<RegistrationRecord | null> {
		return findRegistration(this.pool, registrationId);
	}

	async listStudentRegistrations(userId: string): Promise<RegistrationRecord[]> {
		const { rows } = await this.pool.query<RegistrationRow>(
			`${REGISTRATION_SELECT} WHERE r.user_id = $1 ORDER BY r.registered_at DESC, r.registration_id DESC`, [userId]);
		return rows.map(toRegistration);
	}

	async listActivityRegistrations(activityId: string): Promise<ManagedRegistrationRecord[]> {
		const { rows } = await this.pool.query<RegistrationRow & StudentRow>(
			`SELECT reg.*, st.full_name, st.email, st.faculty_id, st.faculty_name, st.enrollment_year
			 FROM (${REGISTRATION_SELECT} WHERE r.activity_id = $1) reg
			 JOIN (${STUDENT_SELECT}) st ON st.user_id = reg.user_id`, [activityId]);
		return rows.map((row) => ({ ...toRegistration(row), student: toStudent(row) }));
	}

	async transaction<T>(activityId: string, work: (tx: RegistrationTx) => Promise<T>): Promise<T> {
		const client = await this.pool.connect();
		try {
			await client.query('BEGIN');
			await client.query('SELECT 1 FROM "Activity" WHERE activity_id = $1 FOR UPDATE', [activityId]);
			const result = await work(new PgRegistrationTx(client, activityId));
			await client.query('COMMIT');
			return result;
		} catch (err) {
			await client.query('ROLLBACK').catch(() => {});
			if (isUniqueViolation(err)) throw new DuplicateRegistrationError();
			throw err;
		} finally {
			client.release();
		}
	}
}
