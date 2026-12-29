import type {
	ActivityDetailView, ActivityRecord, ActivityRegistrationListView, ActivityStatus, ActivitySummaryView, BookedSession,
	ManagedActivityView, ManagedRegistrationRecord, ManagerCancelResultView, ManagerRegistrationFilters, ManagerRegistrationView,
	MyRegistrationView, RegisterInput, RegisterResultView, RegistrationRecord, RegistrationState, RegistrationStore,
	RegistrationTx, SelectedSessionView, SessionRecord, StudentRecord
} from '../types/Registration.ts';
import { ACTIVE_STATUSES, DuplicateRegistrationError } from '../types/Registration.ts';
import { overlaps } from '../helper/scheduleOverlap.ts';

/** BR-REG-19: default cancellation deadline, 72 hours before the activity starts. */
export const DEFAULT_CANCELLATION_HOURS = 72;
const HOUR_MS = 3_600_000;

/** Statuses a student can see in discovery and detail (BR-ACT-07: drafts and cancelled activities are hidden). */
const VISIBLE_STATUSES: ActivityStatus[] = ['published', 'ongoing', 'completed'];

export type Clock = () => Date;

/** A schedule overlap shown to the student before they confirm (BR-REG-14). */
export interface ScheduleConflict {
	sessionId: string,
	activityId: string,
	activityTitle: string,
	startsAt: string,
	endsAt: string
}

export type RegisterOutcome =
	| { kind: 'ok', result: RegisterResultView }
	| { kind: 'not_found' }
	| { kind: 'closed' }
	| { kind: 'not_eligible' }
	| { kind: 'term_not_offered', termCode: 'HK3' }
	| { kind: 'already_registered', registration: MyRegistrationView }
	| { kind: 'session_required', sessions: SelectedSessionView[] }
	| { kind: 'invalid_session', sessions: SelectedSessionView[] }
	| { kind: 'full' }
	| { kind: 'waitlist_available' }
	| { kind: 'session_full', fullSessions: SelectedSessionView[] }
	| { kind: 'schedule_conflict', conflicts: ScheduleConflict[] };

export type OwnedOutcome<T> =
	| { kind: 'ok', value: T }
	| { kind: 'not_found' }
	| { kind: 'forbidden' };

export type CancelOutcome =
	| OwnedOutcome<MyRegistrationView>
	| { kind: 'cancellation_closed', deadline: string | null }
	| { kind: 'invalid_state', registration: MyRegistrationView };

export type LeaveOutcome =
	| OwnedOutcome<null>
	| { kind: 'invalid_state', registration: MyRegistrationView };

export type ManagerCancelOutcome =
	| OwnedOutcome<ManagerCancelResultView>
	| { kind: 'cancellation_closed', deadline: string | null }
	| { kind: 'invalid_state' };

function iso(date: Date | null): string | null {
	return date ? date.toISOString() : null;
}

function firstStart(activity: ActivityRecord): Date | null {
	if (!activity.sessions.length || activity.sessions.some(session =>
		!Number.isFinite(session.startsAt.getTime()) || !Number.isFinite(session.endsAt.getTime()) ||
		session.startsAt >= session.endsAt)) return null;
	return new Date(Math.min(...activity.sessions.map(session => session.startsAt.getTime())));
}

function selectedSession(s: SessionRecord): SelectedSessionView {
	return { id: s.id, startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), location: s.location };
}

/**
 * Business rules of Activity Registration (UC-10..UC-14; BR-REG-01..26). HTTP-free: `RegistrationController`
 * maps outcomes to responses. Every write runs inside `store.transaction(activityId, …)`, which locks the
 * activity, so capacity, duplicate and FIFO checks are serialized per activity (BR-REG-05, BR-REG-15).
 * Store failures are thrown to the caller (503).
 */
export class RegistrationService {
	private readonly store: RegistrationStore;
	private readonly now: Clock;

	constructor(store: RegistrationStore, now: Clock = () => new Date()) {
		this.store = store;
		this.now = now;
	}

	// ---------- rules shared by reads and writes ----------

	/** BR-REG-19: configured deadline, else 72 h before the first session, clamped to a valid first start. */
	cancellationDeadline(activity: ActivityRecord): Date | null {
		const first = firstStart(activity);
		if (!first) return null;
		const deadline = activity.cancellationDeadline ?? new Date(first.getTime() - DEFAULT_CANCELLATION_HOURS * HOUR_MS);
		return Number.isFinite(deadline.getTime()) ? new Date(Math.min(deadline.getTime(), first.getTime())) : null;
	}

	/** Seats still free are owned by the selected sessions; activity-level capacity is legacy and ignored. */
	private freeSeats(activity: ActivityRecord, sessionIds?: string[]): number {
		let free = Number.POSITIVE_INFINITY;
		for (const session of activity.sessions) {
			if (session.capacity === null) continue;
			if (sessionIds && !sessionIds.includes(session.id)) continue;
			if (!sessionIds && activity.sessions.length !== 1) continue;
			free = Math.min(free, session.capacity - session.confirmedCount);
		}
		return Math.max(0, free);
	}

	/** BR-REG-26 + BR-REG-18: only single-session activities whose Manager enabled the list. */
	private offersWaitlist(activity: ActivityRecord): boolean {
		return activity.waitlistEnabled && activity.sessions.length === 1;
	}

	private isEligible(activity: ActivityRecord, student: StudentRecord | null): boolean {
		if (!student) return false;
		return (activity.eligibleYearFrom == null || student.enrollmentYear >= activity.eligibleYearFrom)
            && (activity.eligibleYearThrough == null || student.enrollmentYear <= activity.eligibleYearThrough)
			&& (activity.eligibleYears === undefined || activity.eligibleYears.length === 0 || activity.eligibleYears.includes(student.enrollmentYear))
            && (activity.eligibleFaculties.length === 0 || activity.eligibleFaculties.some((f) => f.id === student.facultyId))
			&& (!activity.eligiblePrograms || activity.eligiblePrograms.length === 0
				|| (student.programId != null && activity.eligiblePrograms.some((p) => p.id === student.programId)));
	}

	private isWindowOpen(activity: ActivityRecord, at: Date): boolean {
		return activity.status === 'published' && activity.registrationOpensAt <= at && at < activity.registrationClosesAt;
	}

	private registrationState(activity: ActivityRecord, at: Date): RegistrationState {
		if (activity.status === 'published' && at < activity.registrationOpensAt) return 'upcoming';
		if (!this.isWindowOpen(activity, at)) return 'closed';
		return this.freeSeats(activity) === 0 ? 'full' : 'open';
	}

	// ---------- views ----------

	private summary(activity: ActivityRecord, mine: RegistrationRecord | null, at: Date): ActivitySummaryView {
		const first = activity.sessions[0];
		const last = activity.sessions[activity.sessions.length - 1];
		return {
			id: activity.id,
			title: activity.title,
			category: activity.category,
			organization: activity.organization,
			startsAt: iso(first?.startsAt ?? null),
			endsAt: iso(activity.sessions.reduce<Date | null>((max, s) => (!max || s.endsAt > max ? s.endsAt : max), null)),
			location: first?.location ?? last?.location ?? null,
			sessionCount: activity.sessions.length,
			capacity: activity.capacity,
			confirmedCount: activity.confirmedCount,
			availableSeats: activity.sessions.some(session => session.capacity !== null) ? this.freeSeats(activity) : null,
			waitlistEnabled: this.offersWaitlist(activity),
			waitlistCount: activity.waitlistedCount,
			registrationOpensAt: activity.registrationOpensAt.toISOString(),
			registrationClosesAt: activity.registrationClosesAt.toISOString(),
			registrationState: this.registrationState(activity, at),
			myRegistration: mine ? { id: mine.id, status: mine.status, queuePosition: mine.queuePosition } : null
		};
	}

	private detail(activity: ActivityRecord, mine: RegistrationRecord | null, student: StudentRecord | null, at: Date,
		missingTerm: 'HK3' | null = null): ActivityDetailView {
		const state = this.registrationState(activity, at);
		const eligible = this.isEligible(activity, student) && missingTerm === null;
		return {
			...this.summary(activity, mine, at),
			activityStatus: activity.status,
			description: activity.description,
			eligibilityNotes: activity.eligibilityNotes,
			eligibleFaculties: activity.eligibleFaculties.map((f) => ({ ...f })),
			eligible: student ? eligible : null,
			ineligibleReason: student && missingTerm !== null ? 'TERM_NOT_IN_PROGRAM' : null,
			sessions: activity.sessions.map((s) => ({ ...selectedSession(s), capacity: s.capacity, confirmedCount: s.confirmedCount })),
			minSessionsRequired: activity.minSessionsRequired,
			cancellationDeadline: iso(this.cancellationDeadline(activity)),
			waitlistAvailable: state === 'full' && this.offersWaitlist(activity) && eligible && !mine
		};
	}

	private myView(registration: RegistrationRecord, activity: ActivityRecord | null, at: Date): MyRegistrationView {
		const deadline = activity ? this.cancellationDeadline(activity) : null;
		const sessions = activity
			? activity.sessions.filter((s) => registration.sessionIds.includes(s.id)).map(selectedSession)
			: [];
		const activityLive = activity !== null && (activity.status === 'published' || activity.status === 'ongoing');
		return {
			id: registration.id,
			activityId: registration.activityId,
			activityTitle: activity?.title ?? registration.activityId,
			activityStatus: activity?.status ?? 'cancelled',
			status: registration.status,
			attemptNumber: registration.attemptNumber,
			registeredAt: registration.registeredAt.toISOString(),
			confirmedAt: iso(registration.confirmedAt),
			waitlistedAt: iso(registration.waitlistedAt),
			queuePosition: registration.status === 'waitlisted' ? registration.queuePosition : null,
			sessions,
			cancellationDeadline: iso(deadline),
			canCancel: registration.status === 'confirmed' && activityLive && deadline !== null && at < deadline,
			canLeaveWaitlist: registration.status === 'waitlisted'
		};
	}

	private managedView(activity: ActivityRecord): ManagedActivityView {
		return {
			id: activity.id,
			title: activity.title,
			status: activity.status,
			startsAt: iso(firstStart(activity)),
			capacity: activity.capacity,
			confirmedCount: activity.confirmedCount,
			waitlistedCount: activity.waitlistedCount,
			cancelledCount: activity.cancelledCount,
			waitlistEnabled: this.offersWaitlist(activity),
			registrationOpensAt: activity.registrationOpensAt.toISOString(),
			registrationClosesAt: activity.registrationClosesAt.toISOString()
		};
	}

	private managerRegistrationView(registration: ManagedRegistrationRecord, activity: ActivityRecord): ManagerRegistrationView {
		const { student } = registration;
		return {
			id: registration.id,
			status: registration.status,
			attemptNumber: registration.attemptNumber,
			registeredAt: registration.registeredAt.toISOString(),
			confirmedAt: iso(registration.confirmedAt),
			queuePosition: registration.status === 'waitlisted' ? registration.queuePosition : null,
			student: {
				id: student.userId, fullName: student.fullName, email: student.email,
				facultyId: student.facultyId, facultyName: student.facultyName, enrollmentYear: student.enrollmentYear
			},
			sessions: activity.sessions.filter((s) => registration.sessionIds.includes(s.id)).map(selectedSession)
		};
	}

	// ---------- UC-10 (browse, detail, register) and UC-13 (join) ----------

	/** Published activities whose registration has not closed, soonest first, with the student's own entry (FR-001). */
	async listOpenActivities(studentId: string): Promise<ActivitySummaryView[]> {
		const at = this.now();
		const [activities, mine] = await Promise.all([
			this.store.listActivities(['published']),
			this.store.listStudentRegistrations(studentId)
		]);
		return activities
			.filter((a) => at < a.registrationClosesAt)
			.sort((a, b) => a.registrationClosesAt.getTime() - b.registrationClosesAt.getTime() || a.title.localeCompare(b.title))
			.map((a) => this.summary(a, mine.find((r) => r.activityId === a.id && ACTIVE_STATUSES.includes(r.status)) ?? null, at));
	}

	/** One visible activity with everything the registration screen needs (FR-002); null when hidden or unknown. */
	async getActivity(activityId: string, studentId: string): Promise<ActivityDetailView | null> {
		const activity = await this.store.findActivity(activityId);
		if (!activity || (!VISIBLE_STATUSES.includes(activity.status) && !(activity.status === 'cancelled' && activity.wasPublished))) return null;
		const at = this.now();
		const mine = (await this.store.listStudentRegistrations(studentId))
			.find((r) => r.activityId === activityId && ACTIVE_STATUSES.includes(r.status)) ?? null;
		const student = await this.store.findStudent(studentId);
		const missingTerm = student && this.store.missingTerm ? await this.store.missingTerm(activityId, studentId) : null;
		return this.detail(activity, mine, student, at, missingTerm);
	}

	/**
	 * UC-10 (and UC-13 when `joinWaitlist` is set). Check order follows the use case: visibility, window (A2),
	 * eligibility (A3), duplicate (A4), session selection (A11, A13), capacity and waiting list (A5, A14),
	 * schedule conflicts (A6). Everything runs under the activity lock, so the last seat goes to one student (A8).
	 */
	async register(studentId: string, activityId: string, input: RegisterInput): Promise<RegisterOutcome> {
		try {
			return await this.store.transaction(activityId, (tx) => this.registerLocked(tx, studentId, input));
		} catch (err) {
			if (!(err instanceof DuplicateRegistrationError)) throw err;
			// A concurrent request of the same student won the unique index (A4): report the entry it created.
			const existing = (await this.store.listStudentRegistrations(studentId))
				.find((r) => r.activityId === activityId && ACTIVE_STATUSES.includes(r.status));
			const activity = await this.store.findActivity(activityId);
			if (!existing) throw err;
			return { kind: 'already_registered', registration: this.myView(existing, activity, this.now()) };
		}
	}

	private async registerLocked(tx: RegistrationTx, studentId: string, input: RegisterInput): Promise<RegisterOutcome> {
		const at = this.now();
		const activity = await tx.activity();
		if (!activity || !VISIBLE_STATUSES.includes(activity.status)) return { kind: 'not_found' };
		if (!this.isWindowOpen(activity, at)) return { kind: 'closed' };

		const student = await tx.student(studentId);
		if (!this.isEligible(activity, student)) return { kind: 'not_eligible' };
		// UI-009: covers registering and joining the waiting list alike, since both pass through here.
		const missingTerm = tx.missingTerm ? await tx.missingTerm(studentId) : null;
		if (missingTerm !== null) return { kind: 'term_not_offered', termCode: missingTerm };

		const existing = await tx.activeRegistration(studentId);
		if (existing) return { kind: 'already_registered', registration: this.myView(existing, activity, at) };

		const all = activity.sessions.map(selectedSession);
		const known = new Set(activity.sessions.map((s) => s.id));
		const requested = input.sessionIds ?? [];
		if (requested.some((id) => !known.has(id))) return { kind: 'invalid_session', sessions: all };
		let selected: string[];
		if (activity.sessions.length > 1) {
			if (requested.length === 0) return { kind: 'session_required', sessions: all };
			selected = activity.sessions.filter((s) => requested.includes(s.id)).map((s) => s.id);
		} else {
			selected = activity.sessions.map((s) => s.id);
		}

		const warnings: RegisterResultView['warnings'] = [];
		if (activity.sessions.length > 1 && activity.minSessionsRequired !== null && selected.length < activity.minSessionsRequired) {
			warnings.push({
				code: 'BELOW_MIN_SESSIONS',
				message: `You selected ${selected.length} of the ${activity.minSessionsRequired} sessions needed for training-score credit`
			});
		}

		const activityFull = activity.sessions.length === 1 && this.freeSeats(activity, selected) <= 0;
		const fullSessions = activity.sessions.filter((s) => selected.includes(s.id) && s.capacity !== null && s.confirmedCount >= s.capacity);
		if (activityFull || fullSessions.length > 0) {
			if (this.offersWaitlist(activity)) {
				if (!input.joinWaitlist) return { kind: 'waitlist_available' };
				const entry = await tx.insert({ userId: studentId, status: 'waitlisted', sessionIds: selected, at });
				return { kind: 'ok', result: { registration: this.myView(entry, activity, at), warnings } };
			}
			if (!activityFull) return { kind: 'session_full', fullSessions: fullSessions.map(selectedSession) };
			return { kind: 'full' };
		}

		const chosen = activity.sessions.filter((s) => selected.includes(s.id));
		const conflicts = this.conflicts(chosen, await tx.bookedSessions(studentId), activity.id);
		if (conflicts.length > 0 && !input.acknowledgeConflicts) return { kind: 'schedule_conflict', conflicts };
		if (conflicts.length > 0) {
			warnings.push({ code: 'SCHEDULE_CONFLICT', message: `This overlaps with ${[...new Set(conflicts.map((c) => c.activityTitle))].join(', ')}` });
		}

		const registration = await tx.insert({ userId: studentId, status: 'confirmed', sessionIds: selected, at });
		const after = await tx.activity();
		return { kind: 'ok', result: { registration: this.myView(registration, after ?? activity, at), warnings } };
	}

	private conflicts(chosen: SessionRecord[], booked: BookedSession[], activityId: string): ScheduleConflict[] {
		const result: ScheduleConflict[] = [];
		for (const session of chosen) {
			for (const other of booked) {
				if (other.activityId === activityId || !overlaps(session, other)) continue;
				result.push({
					sessionId: session.id, activityId: other.activityId, activityTitle: other.activityTitle,
					startsAt: other.startsAt.toISOString(), endsAt: other.endsAt.toISOString()
				});
			}
		}
		return result;
	}

	// ---------- UC-12 (track) ----------

	/** The student's registrations, newest first, each with its activity's current data. */
	async listMine(studentId: string): Promise<MyRegistrationView[]> {
		const registrations = await this.store.listStudentRegistrations(studentId);
		const at = this.now();
		const activities = new Map<string, ActivityRecord | null>();
		for (const id of new Set(registrations.map((r) => r.activityId))) {
			activities.set(id, await this.store.findActivity(id));
		}
		return registrations
			.slice()
			.sort((a, b) => b.registeredAt.getTime() - a.registeredAt.getTime() || Number(b.id) - Number(a.id))
			.map((r) => this.myView(r, activities.get(r.activityId) ?? null, at));
	}

	/** One registration of the student; another student's registration is forbidden (UC-12 A5). */
	async getMine(studentId: string, registrationId: string): Promise<OwnedOutcome<MyRegistrationView>> {
		const registration = await this.store.findRegistration(registrationId);
		if (!registration) return { kind: 'not_found' };
		if (registration.userId !== studentId) return { kind: 'forbidden' };
		return { kind: 'ok', value: this.myView(registration, await this.store.findActivity(registration.activityId), this.now()) };
	}

	// ---------- UC-11 (cancel) and UC-13 A7 (leave) ----------

	/** Cancels the student's Confirmed registration before the deadline and promotes waiting entries (BR-REG-11/12). */
	async cancelMine(studentId: string, registrationId: string): Promise<CancelOutcome> {
		const found = await this.store.findRegistration(registrationId);
		if (!found) return { kind: 'not_found' };
		if (found.userId !== studentId) return { kind: 'forbidden' };

		return this.store.transaction(found.activityId, async (tx): Promise<CancelOutcome> => {
			const current = await tx.registration(registrationId);
			const activity = await tx.activity();
			const at = this.now();
			if (!current || !activity) return { kind: 'not_found' };
			if (current.status !== 'confirmed') return { kind: 'invalid_state', registration: this.myView(current, activity, at) };
			if (activity.status !== 'published' && activity.status !== 'ongoing') {
				return { kind: 'invalid_state', registration: this.myView(current, activity, at) };
			}
			const deadline = this.cancellationDeadline(activity);
			if (!deadline || at >= deadline || !Number.isFinite(at.getTime())) return { kind: 'cancellation_closed', deadline: iso(deadline) };

			const cancelled = await tx.cancel(registrationId, at, null);
			await this.promote(tx, at);
			return { kind: 'ok', value: this.myView(cancelled, await tx.activity() ?? activity, at) };
		});
	}

	/** Removes the student's waiting entry; no Cancelled row is created and others keep their order (BR-REG-13/20). */
	async leaveWaitlist(studentId: string, registrationId: string): Promise<LeaveOutcome> {
		const found = await this.store.findRegistration(registrationId);
		if (!found) return { kind: 'not_found' };
		if (found.userId !== studentId) return { kind: 'forbidden' };

		return this.store.transaction(found.activityId, async (tx): Promise<LeaveOutcome> => {
			const current = await tx.registration(registrationId);
			if (!current) return { kind: 'not_found' };
			if (current.status !== 'waitlisted') {
				return { kind: 'invalid_state', registration: this.myView(current, await tx.activity(), this.now()) };
			}
			await tx.remove(registrationId);
			return { kind: 'ok', value: null };
		});
	}

	/**
	 * FIFO promotion (BR-REG-07/08): while seats are free, confirm the earliest waiting entry whose student is still
	 * eligible; ineligible entries keep their place. Runs inside the caller's transaction. Returns how many were promoted.
	 */
	private async promote(tx: RegistrationTx, at: Date): Promise<number> {
		let activity = await tx.activity();
		if (!activity || !this.offersWaitlist(activity)) return 0;
		let promoted = 0;
		for (const entry of await tx.waitlisted()) {
			if (this.freeSeats(activity) <= 0) break;
			if (!this.isEligible(activity, await tx.student(entry.userId))) continue;
			const sessionIds = entry.sessionIds.length ? entry.sessionIds : activity.sessions.map((s) => s.id);
			await tx.promote(entry.id, sessionIds, at);
			await tx.notify(entry.userId, 'registration.promoted',
				`A place opened up in "${activity.title}". Your registration is now confirmed.`);
			promoted++;
			activity = (await tx.activity()) ?? activity;
		}
		return promoted;
	}

	// ---------- UC-14 (manage) ----------

	/** Activities the manager is assigned to (BR-ACC-03), soonest first. */
	async listManaged(managerId: string): Promise<ManagedActivityView[]> {
		const activities = await this.store.listManagedActivities(managerId);
		return activities
			.filter((a) => a.status !== 'draft')
			.sort((a, b) => (a.sessions[0]?.startsAt.getTime() ?? Infinity) - (b.sessions[0]?.startsAt.getTime() ?? Infinity)
				|| a.title.localeCompare(b.title))
			.map((a) => this.managedView(a));
	}

	/**
	 * Registrations of one assigned activity, filtered (UC-14 step 3). Order: confirmed by registration time,
	 * then the waiting list in FIFO order (A9), then everything else by time.
	 */
	async listForManager(managerId: string, activityId: string, filters: ManagerRegistrationFilters): Promise<OwnedOutcome<ActivityRegistrationListView>> {
		const activity = await this.store.findActivity(activityId);
		if (!activity) return { kind: 'not_found' };
		if (!(await this.store.isManager(managerId, activityId))) return { kind: 'forbidden' };

		const q = filters.q?.toLowerCase();
		const rank = (r: RegistrationRecord) => (r.status === 'confirmed' ? 0 : r.status === 'waitlisted' ? 1 : 2);
		const items = (await this.store.listActivityRegistrations(activityId))
			.filter((r) => !filters.status || r.status === filters.status)
			.filter((r) => !filters.facultyId || r.student.facultyId === filters.facultyId)
			.filter((r) => filters.enrollmentYear === undefined || r.student.enrollmentYear === filters.enrollmentYear)
			.filter((r) => !q || [r.student.fullName, r.student.email, r.student.userId].some((v) => v.toLowerCase().includes(q)))
			.sort((a, b) => rank(a) - rank(b)
				|| (a.status === 'waitlisted' && b.status === 'waitlisted' ? (a.queueSequence ?? 0) - (b.queueSequence ?? 0) : 0)
				|| a.registeredAt.getTime() - b.registeredAt.getTime()
				|| Number(a.id) - Number(b.id))
			.map((r) => this.managerRegistrationView(r, activity));
		return { kind: 'ok', value: { activity: this.managedView(activity), items } };
	}

	/**
	 * UC-14 A10: an assigned manager cancels a Confirmed registration (or removes a waiting entry) with a reason.
	 * Confirmed seats close at first start. Waiting entries close at last end. Audited with before/after values, the student is notified,
	 * and a released seat goes to the waiting list (BR-REG-25).
	 */
	async cancelByManager(managerId: string, registrationId: string, reason: string): Promise<ManagerCancelOutcome> {
		const found = await this.store.findRegistration(registrationId);
		if (!found) return { kind: 'not_found' };
		if (!(await this.store.isManager(managerId, found.activityId))) return { kind: 'forbidden' };

		return this.store.transaction(found.activityId, async (tx): Promise<ManagerCancelOutcome> => {
			const current = await tx.registration(registrationId);
			const activity = await tx.activity();
			if (!current || !activity) return { kind: 'not_found' };
			if (!await tx.isManager(managerId)) return { kind: 'forbidden' };
			const at = this.now();
			const end = activity.sessions.reduce<Date | null>((max, s) => (!max || s.endsAt > max ? s.endsAt : max), null);
			if (current.status === 'waitlisted' && end && at >= end) return { kind: 'cancellation_closed', deadline: end.toISOString() };

			if (current.status === 'waitlisted') {
				await tx.remove(registrationId);
				await tx.audit({ actorUserId: managerId, registrationId, action: 'registration.waitlist_remove', reason, before: current, after: null });
				await tx.notify(current.userId, 'registration.waitlist_removed',
					`You were removed from the waiting list of "${activity.title}". Reason: ${reason}`);
				return { kind: 'ok', value: { registrationId, outcome: 'removed', promotedCount: 0 } };
			}
			if (current.status !== 'confirmed') return { kind: 'invalid_state' };

			const first = firstStart(activity);
			if (activity.status !== 'published' || !first || !(at < first)) {
				return { kind: 'cancellation_closed', deadline: first?.toISOString() ?? null };
			}
			const cancelled = await tx.cancel(registrationId, at, managerId);
			await tx.audit({ actorUserId: managerId, registrationId, action: 'registration.cancel', reason, before: current, after: cancelled });
			await tx.notify(current.userId, 'registration.cancelled_by_manager',
				`Your registration for "${activity.title}" was cancelled by the activity manager. Reason: ${reason}`);
			const promotedCount = await this.promote(tx, at);
			return { kind: 'ok', value: { registrationId, outcome: 'cancelled', promotedCount } };
		});
	}
}
