// In-memory RegistrationStore for unit and integration tests (src/specs/006-activity-registration).
// Same rules as RegistrationRepository: transactions on one activity run one at a time, a failing
// transaction leaves no change, and a second active entry for a student and activity is a duplicate.
import type {
	ActivityRecord, ActivityStatus, BookedSession, ManagedRegistrationRecord, RegistrationRecord, RegistrationStatus,
	RegistrationStore, RegistrationTx, StudentRecord
} from '../../src/types/Registration.ts';
import { ACTIVE_STATUSES, DuplicateRegistrationError } from '../../src/types/Registration.ts';

export interface FakeActivity {
	id: string, title: string, status: ActivityStatus, capacity: number | null, wasPublished?: boolean,
	registrationOpensAt: Date, registrationClosesAt: Date,
	waitlistEnabled: boolean, cancellationDeadline: Date | null, minSessionsRequired: number | null,
	sessions: { id: string, startsAt: Date, endsAt: Date, location: string | null, capacity: number | null }[],
	eligibleFacultyIds: string[], eligibleYearFrom?: number | null, eligibleYearThrough?: number | null, eligibleYears?: number[], managers: string[],
	/** specs/011: program ids that may register (absent or empty: every program). */
	eligibleProgramIds?: string[]
}

export interface FakeRegistration {
	id: string, activityId: string, userId: string, attemptNumber: number, status: RegistrationStatus,
	registeredAt: Date, waitlistedAt: Date | null, confirmedAt: Date | null, queueSequence: number | null,
	decidedBy: string | null, sessionIds: string[]
}

export interface FakeNotification { userId: string, activityId: string, type: string, message: string }
export interface FakeRegistrationAudit { actorUserId: string, registrationId: string, action: string, reason: string,
	before: RegistrationRecord | null, after: RegistrationRecord | null }

interface State {
	registrations: FakeRegistration[],
	notifications: FakeNotification[],
	audit: FakeRegistrationAudit[],
	nextId: number,
	nextQueue: number
}

const HOUR = 3_600_000;
export const NOW = new Date('2026-12-01T03:00:00.000Z');
export const at = (hoursFromNow: number) => new Date(NOW.getTime() + hoursFromNow * HOUR);

let sessionSeq = 100;

/** A published, open, single-session activity starting in 10 days; override anything. */
export function fakeActivity(overrides: Partial<FakeActivity> & { id: string }): FakeActivity {
	return {
		title: `Activity ${overrides.id}`,
		status: 'published',
		capacity: 10,
		registrationOpensAt: at(-48),
		registrationClosesAt: at(24 * 7),
		waitlistEnabled: false,
		cancellationDeadline: null,
		minSessionsRequired: null,
		sessions: [{ id: String(sessionSeq++), startsAt: at(24 * 10), endsAt: at(24 * 10 + 3), location: 'Hall A', capacity: overrides.capacity === undefined ? 10 : overrides.capacity }],
		eligibleFacultyIds: [],
		managers: ['manager'],
		...overrides
	};
}

export const STUDENTS: StudentRecord[] = [
	{ userId: 'student', fullName: 'Nguyen Van An', email: 'an@student.hcmus.edu.vn', facultyId: 'IT', facultyName: 'Information Technology', enrollmentYear: 2024, programId: '4' },
	{ userId: 'student2', fullName: 'Tran Thi Binh', email: 'binh@student.hcmus.edu.vn', facultyId: 'IT', facultyName: 'Information Technology', enrollmentYear: 2023 },
	{ userId: 'student3', fullName: 'Le Van Cuong', email: 'cuong@student.hcmus.edu.vn', facultyId: 'MATH', facultyName: 'Mathematics', enrollmentYear: 2024 },
	{ userId: 'student4', fullName: 'Pham Thi Dung', email: 'dung@student.hcmus.edu.vn', facultyId: 'IT', facultyName: 'Information Technology', enrollmentYear: 2025 }
];

export class FakeRegistrationStore implements RegistrationStore {
	activities: FakeActivity[];
	students: StudentRecord[];
	state: State = { registrations: [], notifications: [], audit: [], nextId: 1, nextQueue: 1 };
	fail = false;
	/** UI-009: `activityId/userId` pairs whose student program has no HK3 while the activity runs only in one. */
	missingTerms = new Set<string>();
	/** Fails the next write inside a transaction (simulates a save failure mid-transaction). */
	failNextWrite = false;
	private queue: Promise<unknown> = Promise.resolve();

	constructor(activities: FakeActivity[] = [], students: StudentRecord[] = STUDENTS) {
		this.activities = activities;
		this.students = students;
	}

	get registrations() { return this.state.registrations; }
	get notifications() { return this.state.notifications; }
	get audit() { return this.state.audit; }

	/** Adds a registration directly (test setup). */
	seed(r: Partial<FakeRegistration> & { activityId: string, userId: string, status: RegistrationStatus }): FakeRegistration {
		const activity = this.activities.find((a) => a.id === r.activityId);
		const row: FakeRegistration = {
			id: String(this.state.nextId++),
			attemptNumber: 1,
			registeredAt: at(-24),
			waitlistedAt: r.status === 'waitlisted' ? at(-24) : null,
			confirmedAt: r.status === 'confirmed' ? at(-24) : null,
			queueSequence: r.status === 'waitlisted' ? this.state.nextQueue++ : null,
			decidedBy: null,
			sessionIds: r.status === 'cancelled' ? [] : (activity?.sessions.length === 1 ? [activity.sessions[0]!.id] : []),
			...r
		};
		this.state.registrations.push(row);
		return row;
	}

	private check() { if (this.fail) throw new Error('db down'); }

	toActivity(a: FakeActivity): ActivityRecord {
		const regs = this.state.registrations.filter((r) => r.activityId === a.id);
		const confirmed = regs.filter((r) => r.status === 'confirmed');
		return {
			id: a.id, title: a.title, description: `About ${a.title}`, eligibilityNotes: null, eligibleYearFrom:a.eligibleYearFrom??null, eligibleYearThrough:a.eligibleYearThrough??null,
			category: 'Community Service', organization: 'Student Union', status: a.status, wasPublished: a.wasPublished, capacity: a.capacity,
			eligibleYears:a.eligibleYears,
			registrationOpensAt: a.registrationOpensAt, registrationClosesAt: a.registrationClosesAt,
			waitlistEnabled: a.waitlistEnabled, cancellationDeadline: a.cancellationDeadline, minSessionsRequired: a.minSessionsRequired,
			confirmedCount: confirmed.length,
			waitlistedCount: regs.filter((r) => r.status === 'waitlisted').length,
			cancelledCount: regs.filter((r) => r.status === 'cancelled').length,
			sessions: [...a.sessions].sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime()).map((s) => ({
				...s, confirmedCount: confirmed.filter((r) => r.sessionIds.includes(s.id)).length
			})),
			eligibleFaculties: a.eligibleFacultyIds.map((id) => ({ id, name: `Faculty ${id}` })),
			eligiblePrograms: (a.eligibleProgramIds ?? []).map((id) => ({ id, name: `Program ${id}` }))
		};
	}

	toRecord(r: FakeRegistration): RegistrationRecord {
		const queuePosition = r.status === 'waitlisted'
			? this.state.registrations.filter((w) => w.activityId === r.activityId && w.status === 'waitlisted'
				&& (w.queueSequence ?? 0) <= (r.queueSequence ?? 0)).length
			: null;
		return {
			id: r.id, activityId: r.activityId, userId: r.userId, attemptNumber: r.attemptNumber, status: r.status,
			registeredAt: r.registeredAt, waitlistedAt: r.waitlistedAt, confirmedAt: r.confirmedAt,
			queueSequence: r.queueSequence, queuePosition, sessionIds: [...r.sessionIds]
		};
	}

	async listActivities(statuses: ActivityStatus[]) {
		this.check();
		return this.activities.filter((a) => statuses.includes(a.status)).map((a) => this.toActivity(a));
	}
	async listManagedActivities(managerId: string) {
		this.check();
		return this.activities.filter((a) => a.managers.includes(managerId)).map((a) => this.toActivity(a));
	}
	async findActivity(activityId: string) {
		this.check();
		const a = this.activities.find((x) => x.id === activityId);
		return a ? this.toActivity(a) : null;
	}
	async findStudent(userId: string) {
		this.check();
		const s = this.students.find((x) => x.userId === userId);
		return s ? { ...s } : null;
	}
	async missingTerm(activityId: string, userId: string): Promise<'HK3' | null> {
		this.check();
		return this.missingTerms.has(`${activityId}/${userId}`) ? 'HK3' : null;
	}
	async isManager(managerId: string, activityId: string) {
		this.check();
		return this.activities.some((a) => a.id === activityId && a.managers.includes(managerId));
	}
	async findRegistration(registrationId: string) {
		this.check();
		const r = this.state.registrations.find((x) => x.id === registrationId);
		return r ? this.toRecord(r) : null;
	}
	async listStudentRegistrations(userId: string) {
		this.check();
		return this.state.registrations.filter((r) => r.userId === userId)
			.sort((a, b) => b.registeredAt.getTime() - a.registeredAt.getTime()).map((r) => this.toRecord(r));
	}
	async listActivityRegistrations(activityId: string): Promise<ManagedRegistrationRecord[]> {
		this.check();
		return this.state.registrations.filter((r) => r.activityId === activityId).map((r) => ({
			...this.toRecord(r), student: { ...this.students.find((s) => s.userId === r.userId)! }
		}));
	}

	/** Serialized like the activity row lock (one lock for all activities is stricter, and fine for tests). */
	transaction<T>(activityId: string, work: (tx: RegistrationTx) => Promise<T>): Promise<T> {
		const run = async () => {
			this.check();
			const snapshot = structuredClone(this.state);
			try {
				return await work(this.tx(activityId));
			} catch (err) {
				this.state = snapshot;
				throw err;
			}
		};
		const result = this.queue.then(run, run);
		this.queue = result.catch(() => undefined);
		return result;
	}

	private write() {
		if (this.failNextWrite) {
			this.failNextWrite = false;
			throw new Error('write failed');
		}
	}

	private tx(activityId: string): RegistrationTx {
		const store = this;
		const find = (id: string) => store.state.registrations.find((r) => r.id === id);
		return {
			async isManager(id) { return store.isManager(id, activityId); },
			async activity() { return store.findActivity(activityId); },
			async student(userId: string) { return store.findStudent(userId); },
			async missingTerm(userId: string) { return store.missingTerm(activityId, userId); },
			async activeRegistration(userId: string) {
				const r = store.state.registrations.find((x) => x.activityId === activityId && x.userId === userId && ACTIVE_STATUSES.includes(x.status));
				return r ? store.toRecord(r) : null;
			},
			async registration(id: string) { const r = find(id); return r ? store.toRecord(r) : null; },
			async bookedSessions(userId: string): Promise<BookedSession[]> {
				const result: BookedSession[] = [];
				for (const r of store.state.registrations) {
					if (r.userId !== userId || r.status !== 'confirmed' || r.activityId === activityId) continue;
					const a = store.activities.find((x) => x.id === r.activityId)!;
					for (const s of a.sessions) {
						if (r.sessionIds.length === 0 || r.sessionIds.includes(s.id)) {
							result.push({ activityId: a.id, activityTitle: a.title, startsAt: s.startsAt, endsAt: s.endsAt });
						}
					}
				}
				return result;
			},
			async insert(input) {
				store.write();
				if (store.state.registrations.some((r) => r.activityId === activityId && r.userId === input.userId && ACTIVE_STATUSES.includes(r.status))) {
					throw new DuplicateRegistrationError();
				}
				const attempts = store.state.registrations.filter((r) => r.activityId === activityId && r.userId === input.userId).length;
				const row: FakeRegistration = {
					id: String(store.state.nextId++), activityId, userId: input.userId, attemptNumber: attempts + 1, status: input.status,
					registeredAt: input.at, waitlistedAt: input.status === 'waitlisted' ? input.at : null,
					confirmedAt: input.status === 'confirmed' ? input.at : null,
					queueSequence: input.status === 'waitlisted' ? store.state.nextQueue++ : null,
					decidedBy: null, sessionIds: [...input.sessionIds]
				};
				store.state.registrations.push(row);
				return store.toRecord(row);
			},
			async cancel(id: string, _at: Date, decidedBy: string | null) {
				store.write();
				const r = find(id)!;
				if (r.status === 'confirmed') { r.status = 'cancelled'; r.decidedBy = decidedBy; }
				return store.toRecord(r);
			},
			async remove(id: string) {
				store.write();
				store.state.registrations = store.state.registrations.filter((r) => !(r.id === id && r.status === 'waitlisted'));
			},
			async waitlisted() {
				return store.state.registrations.filter((r) => r.activityId === activityId && r.status === 'waitlisted')
					.sort((a, b) => (a.queueSequence ?? 0) - (b.queueSequence ?? 0)).map((r) => store.toRecord(r));
			},
			async promote(id: string, sessionIds: string[], when: Date) {
				store.write();
				const r = find(id)!;
				if (r.status === 'waitlisted') {
					r.status = 'confirmed';
					r.confirmedAt = when;
					r.sessionIds = [...new Set([...r.sessionIds, ...sessionIds])];
				}
				return store.toRecord(r);
			},
			async notify(userId: string, type: string, message: string) {
				store.write();
				store.state.notifications.push({ userId, activityId, type, message });
			},
			async audit(entry) {
				store.write();
				store.state.audit.push({ ...entry });
			}
		};
	}
}
