/**
 * Types of the Activity Registration feature (UC-10..UC-14, src/specs/006-activity-registration).
 * Records are what a store returns (Date objects); views are the API shapes (ISO strings), matching
 * contracts/registration-api.md.
 */

export type ActivityStatus = 'draft' | 'published' | 'ongoing' | 'completed' | 'cancelled';
export type RegistrationStatus = 'confirmed' | 'waitlisted' | 'cancelled' | 'pending_approval' | 'rejected';
/** Registration state of an activity for a student, computed at request time. */
export type RegistrationState = 'upcoming' | 'open' | 'closed' | 'full';

/** Statuses that hold the student's single active entry for an activity (BR-REG-03, unique index). */
export const ACTIVE_STATUSES: readonly RegistrationStatus[] = ['pending_approval', 'confirmed', 'waitlisted'];

// ---------- records ----------

/** One scheduled session ("ActivitySchedule" row) with its confirmed selections. */
export interface SessionRecord {
	id: string,
	startsAt: Date,
	endsAt: Date,
	location: string | null,
	capacity: number | null,
	confirmedCount: number
}

export interface ActivityRecord {
	id: string,
	title: string,
	description: string | null,
	eligibilityNotes: string | null,
	eligibleYearFrom?: number | null, eligibleYearThrough?: number | null, eligibleYears?: number[],
	category: string,
	organization: string,
	status: ActivityStatus,
	wasPublished?: boolean,
	capacity: number | null,
	registrationOpensAt: Date,
	registrationClosesAt: Date,
	waitlistEnabled: boolean,
	cancellationDeadline: Date | null,
	minSessionsRequired: number | null,
	confirmedCount: number,
	waitlistedCount: number,
	cancelledCount: number,
	/** Ordered by start time. */
	sessions: SessionRecord[],
	/** Empty means every faculty may register. */
	eligibleFaculties: { id: string, name: string }[],
	/** specs/011: empty or absent means every program may register. */
	eligiblePrograms?: { id: string, name: string }[]
}

export interface RegistrationRecord {
	id: string,
	activityId: string,
	userId: string,
	attemptNumber: number,
	status: RegistrationStatus,
	registeredAt: Date,
	waitlistedAt: Date | null,
	confirmedAt: Date | null,
	/** FIFO arrival order of a waiting entry; null for entries that never waited. */
	queueSequence: number | null,
	/** 1-based rank among the activity's current waiting entries; null unless waitlisted. */
	queuePosition: number | null,
	sessionIds: string[]
}

export interface StudentRecord {
	userId: string,
	fullName: string,
	email: string,
	facultyId: string,
	facultyName: string,
	enrollmentYear: number,
	/** specs/011: null until the student's program is known. */
	programId?: string | null
}

/** A Confirmed session of the student in another activity, for conflict checks (BR-REG-14). */
export interface BookedSession {
	activityId: string,
	activityTitle: string,
	startsAt: Date,
	endsAt: Date
}

// ---------- store ----------

/**
 * Operations available inside one registration transaction. The activity row is locked for the whole
 * transaction, so every read sees the latest committed state and no other write to the activity runs meanwhile.
 */
export interface RegistrationTx {
	isManager(managerId: string): Promise<boolean>,
	/** The locked activity with current counts, or null when it does not exist. */
	activity(): Promise<ActivityRecord | null>,
	student(userId: string): Promise<StudentRecord | null>,
	/** The student's active entry (pending, confirmed or waitlisted) for this activity. */
	activeRegistration(userId: string): Promise<RegistrationRecord | null>,
	registration(registrationId: string): Promise<RegistrationRecord | null>,
	/** Sessions of the student's other Confirmed registrations. */
	bookedSessions(userId: string): Promise<BookedSession[]>,
	/** UI-009: the term code ('HK3') this activity runs in that the student's own program calendar does not have; null otherwise. */
	missingTerm?(userId: string): Promise<'HK3' | null>,
	/** Inserts a new attempt (next attempt number; waiting entries get the next queue sequence). */
	insert(input: { userId: string, status: 'confirmed' | 'waitlisted', sessionIds: string[], at: Date }): Promise<RegistrationRecord>,
	/** Confirmed → cancelled. `decidedBy` is set for staff decisions (manager cancellation), null for the student. */
	cancel(registrationId: string, at: Date, decidedBy: string | null): Promise<RegistrationRecord>,
	/** Deletes a waiting entry (BR-REG-20: leaving creates no Cancelled status). */
	remove(registrationId: string): Promise<void>,
	/** Waiting entries of the activity in FIFO order. */
	waitlisted(): Promise<RegistrationRecord[]>,
	/** Waitlisted → confirmed, linking the given sessions. */
	promote(registrationId: string, sessionIds: string[], at: Date): Promise<RegistrationRecord>,
	/** Notification + pending email intent for the student, committed with the change. */
	notify(userId: string, type: string, message: string): Promise<void>,
	/** AuditLog row (entity "Registration"). */
	audit(entry: { actorUserId: string, registrationId: string, action: string, reason: string,
		before: RegistrationRecord | null, after: RegistrationRecord | null }): Promise<void>
}

/** A registration with its student, for the manager list. */
export interface ManagedRegistrationRecord extends RegistrationRecord {
	student: StudentRecord
}

/**
 * Storage for registrations. `RegistrationRepository` (PostgreSQL) in production, `FakeRegistrationStore`
 * in tests. Infrastructure failures are thrown.
 */
export interface RegistrationStore {
	/** Activities with the given statuses, with counts, sessions and eligibility. */
	listActivities(statuses: ActivityStatus[]): Promise<ActivityRecord[]>,
	/** Activities the manager is assigned to (`ActivityManage`), any status. */
	listManagedActivities(managerId: string): Promise<ActivityRecord[]>,
	findActivity(activityId: string): Promise<ActivityRecord | null>,
	/** The student profile used for eligibility; null when the user is not a student. */
	findStudent(userId: string): Promise<StudentRecord | null>,
	/** UI-009: see `RegistrationTx.missingTerm`, outside a transaction. */
	missingTerm?(activityId: string, userId: string): Promise<'HK3' | null>,
	isManager(managerId: string, activityId: string): Promise<boolean>,
	findRegistration(registrationId: string): Promise<RegistrationRecord | null>,
	/** All attempts of the student, newest first. */
	listStudentRegistrations(userId: string): Promise<RegistrationRecord[]>,
	listActivityRegistrations(activityId: string): Promise<ManagedRegistrationRecord[]>,
	/**
	 * Runs `work` in one transaction holding a lock on the activity. Commits when `work` resolves, rolls back
	 * when it throws. Throws `DuplicateRegistrationError` when the one-active-entry index rejects an insert.
	 */
	transaction<T>(activityId: string, work: (tx: RegistrationTx) => Promise<T>): Promise<T>
}

/** The unique index `registration_one_active_attempt` rejected a second active entry (concurrent duplicate). */
export class DuplicateRegistrationError extends Error {
	constructor() {
		super('The student already has an active registration for this activity');
		this.name = 'DuplicateRegistrationError';
	}
}

// ---------- input ----------

export interface RegisterInput {
	sessionIds?: string[],
	joinWaitlist?: boolean,
	acknowledgeConflicts?: boolean
}

export interface ManagerRegistrationFilters {
	status?: 'confirmed' | 'waitlisted' | 'cancelled',
	facultyId?: string,
	enrollmentYear?: number,
	q?: string
}

// ---------- views (API shapes) ----------

export interface SessionView {
	id: string,
	startsAt: string,
	endsAt: string,
	location: string | null,
	capacity: number | null,
	confirmedCount: number
}

export interface SelectedSessionView {
	id: string,
	startsAt: string,
	endsAt: string,
	location: string | null
}

export interface ActivitySummaryView {
	id: string,
	title: string,
	category: string,
	organization: string,
	startsAt: string | null,
	endsAt: string | null,
	location: string | null,
	sessionCount: number,
	capacity: number | null,
	confirmedCount: number,
	availableSeats: number | null,
	waitlistEnabled: boolean,
	waitlistCount: number,
	registrationOpensAt: string,
	registrationClosesAt: string,
	registrationState: RegistrationState,
	myRegistration: { id: string, status: RegistrationStatus, queuePosition: number | null } | null
}

export interface ActivityDetailView extends ActivitySummaryView {
	activityStatus?: ActivityStatus,
	description: string | null,
	eligibilityNotes: string | null,
	eligibleFaculties: { id: string, name: string }[],
	eligible: boolean | null,
	/** UI-009: why `eligible` is false when the reason is not a participation filter of the activity. */
	ineligibleReason?: 'TERM_NOT_IN_PROGRAM' | null,
	sessions: SessionView[],
	minSessionsRequired: number | null,
	cancellationDeadline: string | null,
	waitlistAvailable: boolean
}

export interface MyRegistrationView {
	id: string,
	activityId: string,
	activityTitle: string,
	activityStatus: ActivityStatus,
	status: RegistrationStatus,
	attemptNumber: number,
	registeredAt: string,
	confirmedAt: string | null,
	waitlistedAt: string | null,
	queuePosition: number | null,
	sessions: SelectedSessionView[],
	cancellationDeadline: string | null,
	canCancel: boolean,
	canLeaveWaitlist: boolean
}

export type RegistrationWarningCode = 'BELOW_MIN_SESSIONS' | 'SCHEDULE_CONFLICT';

export interface RegisterResultView {
	registration: MyRegistrationView,
	warnings: { code: RegistrationWarningCode, message: string }[]
}

export interface ManagedActivityView {
	id: string,
	title: string,
	status: ActivityStatus,
	startsAt: string | null,
	capacity: number | null,
	confirmedCount: number,
	waitlistedCount: number,
	cancelledCount: number,
	waitlistEnabled: boolean,
	registrationOpensAt: string,
	registrationClosesAt: string
}

export interface ManagerRegistrationView {
	id: string,
	status: RegistrationStatus,
	attemptNumber: number,
	registeredAt: string,
	confirmedAt: string | null,
	queuePosition: number | null,
	student: { id: string, fullName: string, email: string, facultyId: string, facultyName: string, enrollmentYear: number },
	sessions: SelectedSessionView[]
}

export interface ActivityRegistrationListView {
	activity: ManagedActivityView,
	items: ManagerRegistrationView[]
}

export interface ManagerCancelResultView {
	registrationId: string,
	outcome: 'cancelled' | 'removed',
	promotedCount: number
}
