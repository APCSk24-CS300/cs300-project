import type { ActivityScoringPublication } from '../services/ActivityPolicyPublisher.ts';

export type PublicationCheck = (activity: Activity, semesters: SemesterRef[]) => FieldError[];
export type PublicationOutcome = TransitionOutcome | { kind: 'not_publishable', errors: FieldError[] } | { kind: 'forbidden' };

// Types of the manager's Activity Management area (UC-18, UC-19), shaped like openapi.yaml 1.5.0 (specs/007-activity-management).

import type { RichDocument } from '../helper/richDocument.ts';
import type { AttachmentView, StoredAttachment } from './ActivityAttachment.ts';

export type ActivityStatus = 'draft' | 'published' | 'ongoing' | 'completed' | 'cancelled';
export type AccessMode = 'online' | 'offline' | 'hybrid';
export type ActivityTopic = 'a' | 'b' | 'neither';

export interface FieldError {
	field: string,
	code: 'REQUIRED' | 'INVALID_VALUE' | 'INVALID_RANGE' | 'RULE_VIOLATION' | string,
	message: string
}

export interface SessionInput {
	mandatory?: boolean
	startsAt: string,
	endsAt: string,
	accessMode: AccessMode,
	location?: string | null,
	/** specs/011: the room of an offline or hybrid session; the server writes its composed label into `location`. */
	roomId?: string | null,
	accessLink?: string | null,
	capacity?: number | null
}

export interface Session extends SessionInput {
	sessionId: string,
	location: string | null,
	roomId: string | null,
	room?: import('./ReferenceData.ts').SessionRoom | null,
	accessLink: string | null,
	capacity: number | null
}

/** The section a manager chooses for an activity (spec 010); stored as `proposed`. */
export interface TrainingSectionInput {
	policyKey: string,
	sectionKey: string,
	reason: string
}

/** The stored section of an activity (Activity.training_* columns, migration 010). A relationship, never a point award. */
export interface ActivityTrainingSection {
	display?: import('../repositories/TrainingPolicyTextRepository.ts').PolicyDisplayText,
	policyKey: string,
	sectionKey: string,
	title: string | null,
	classification: 'proposed' | 'confirmed',
	reason: string
}

export interface Eligibility {
	enrollmentYears: number[],
	facultyIds: string[],
	/** specs/011: empty or absent means every program. */
	programIds?: string[]
}

/** A draft as the rules see it: every field optional, because a draft may be saved incomplete. Ids are strings, as in the contract. */
export interface ActivityDraft {
	title?: string,
	description?: string | null,
	/** The description as a rich document (D-046); the service sets it together with the plain-text `description`. */
	descriptionDoc?: RichDocument | null,
	organizationId?: string,
	categoryId?: string | null,
	topic?: ActivityTopic,
	semesterId?: string | null,
	secondSemesterId?: string | null,
	scoringSemesterId?: string | null,
	eligibility?: Eligibility,
	registrationOpensAt?: string,
	registrationClosesAt?: string,
	waitlistEnabled?: boolean,
	capacity?: number | null,
	minAttendedSessions?: number | null,
	sessions?: SessionInput[],
	/** The proposed training policy section (spec 010); null clears it. */
	trainingSection?: TrainingSectionInput | null
}

export interface SemesterRef {
	id: string,
	startsAt: string
}

export interface RuleContext {
	semesters: SemesterRef[]
}

/** The editable fields. Anything else in a request body is refused (the cancellation deadline in particular). */
export const DRAFT_FIELDS: readonly string[] = [
	'title', 'description', 'descriptionDoc', 'organizationId', 'categoryId', 'topic', 'semesterId', 'secondSemesterId', 'scoringSemesterId',
	'eligibility', 'registrationOpensAt', 'registrationClosesAt', 'waitlistEnabled', 'capacity', 'minAttendedSessions', 'sessions', 'trainingSection'
];

export interface ActivitySummary {
	activityId: string,
	title: string,
	status: ActivityStatus,
	organizationId: string,
	organizationName: string,
	startsAt: string | null,
	registrationOpensAt: string | null,
	registrationClosesAt: string | null,
	capacity: number | null,
	confirmedCount: number,
	canManage: boolean,
	version: number
}

export interface NotificationOutcome {
	status: 'queued' | 'failed',
	recipientCount: number,
	failedReason?: string | null
}

export interface Activity {
	activityId: string,
	title: string,
	description: string | null,
	/** Always present when `description` is: an older plain-text description comes back as paragraphs. */
	descriptionDoc: RichDocument | null,
	/** Downloadable files and the images used inside the text, apart (D-073). */
	files: AttachmentView[],
	inlineImages: AttachmentView[],
	status: ActivityStatus,
	organizationId: string,
	/** Null only while the activity is a draft (or was cancelled before publication), see D-033. */
	categoryId: string | null,
	topic: ActivityTopic,
	semesterId: string | null,
	secondSemesterId: string | null,
	scoringSemesterId: string | null,
	eligibility: Eligibility,
	registrationOpensAt: string | null,
	registrationClosesAt: string | null,
	cancellationDeadline: string | null,
	waitlistEnabled: boolean,
	capacity: number | null,
	minAttendedSessions: number | null,
	sessions: Session[],
	confirmedCount: number,
	canManage: boolean,
	allowedTransitions: ActivityStatus[],
	version: number,
	createdAt: string,
	updatedAt: string,
	/** Optional so stores written before spec 010 still type-check; the database store always sets it. */
	trainingSection?: ActivityTrainingSection | null,
	notifications?: NotificationOutcome | null
}

export interface Announcement {
	announcementId: string,
	activityId: string,
	title: string,
	message: string,
	bodyDoc: RichDocument | null,
	publishedAt: string,
	authorName: string | null
}

// ---- Store contract (the repository and the in-memory fake implement it) ----

export interface ListQuery {
	page: number,
	limit: number,
	status?: ActivityStatus,
	organizationId?: string,
	q?: string,
	/** Only activities the viewer is linked to through ActivityManage. */
	linkedOnly?: boolean,
	/** Only activities the viewer created. */
	createdByViewer?: boolean
}

export interface Displaced {
	userId: string,
	registrationId: string,
	to: 'waitlisted' | 'cancelled'
}

export type CreateOutcome = { kind: 'ok', activity: Activity };

export type UpdateOutcome =
	| { kind: 'ok', activity: Activity, displaced: Displaced[], promoted?: { userId: string, registrationId: string }[], changed: string[], scheduleChanged: boolean }
	| { kind: 'not_found' }
	| { kind: 'precondition_failed', current: Activity }
	| { kind: 'closed', status: ActivityStatus }
	| { kind: 'session_in_use' }
	| { kind: 'scoring_semester_bound' }
	| { kind: 'eligibility_change_blocked', activeRegistrationCount: number }
	| { kind: 'capacity_confirmation_required', confirmedCount: number, excessCount: number };

export type TransitionOutcome =
	| { kind: 'ok', activity: Activity, previous: ActivityStatus }
	| { kind: 'not_found' }
	| { kind: 'precondition_failed', current: Activity }
	| { kind: 'invalid_transition', status: ActivityStatus };

export interface UpdateInput {
	activityId: string,
	expectedVersion: number | null,
	actorUserId: string,
	/** The merged, validated activity the row becomes (everything except status and version). */
	next: ActivityDraft,
	deadline: string | null,
	confirmCapacityReduction: boolean
}

export interface NoticeInput {
	activityId: string,
	type: string,
	message: string,
	/** Only these people, or everyone attached to the activity (confirmed, waitlisted, followers) when absent. */
	userIds?: string[],
	announcementId?: string
}

export interface AnnouncementInput {
	activityId: string,
	actorUserId: string,
	title: string,
	message: string,
	/** The message as a rich document; `message` is its plain-text copy (D-046). */
	bodyDoc?: RichDocument | null
}

/** The parent scope a change came from (D-099). */
export type ActorScope = 'faculty' | 'office';

/** Where a change came from, stored with the audit row. `actorScope` is set only when the owning organization is below the actor's own. */
export interface ChangeOrigin {
	actorScope?: ActorScope,
	actorOrganizationId: string | null,
	actorOrganizationName: string | null,
	owningOrganizationId: string,
	owningOrganizationName: string
}

export interface HistoryChange {
	field: string,
	before: unknown,
	after: unknown
}

/** One change of an activity or of one of its announcements (contract `ActivityHistoryEntry`, D-100). */
export interface HistoryEntry {
	entryId: string,
	occurredAt: string,
	action: string,
	reason: string,
	actorName: string | null,
	actorOrganizationName: string | null,
	owningOrganizationName: string | null,
	actorScope: ActorScope | null,
	changes: HistoryChange[]
}

/** What a manager may reach, derived from the database on every request (D-055). `office` means every organization. */
export interface ManagerScope {
	organizationIds: string[],
	office: boolean
}

export interface ManagerActivityStore {
	semesters(): Promise<SemesterRef[]>,
	/** The ids of the non-deleted inline images of an activity: what an `image` node of its documents may use (D-048). */
	inlineImageIds?(activityId: string): Promise<Set<string>>,
	/** Unknown category, semester or faculty ids in a draft, as field errors. */
	unknownReferences(draft: ActivityDraft): Promise<FieldError[]>,
	/** The organizations in the person's scope: active memberships with a scope level, plus the descendants for faculty and office levels (D-055). */
	scopeFor(userId: string): Promise<ManagerScope>,
	/** The ids of <code>scopeFor</code>, for callers that need no more. */
	memberOrganizationIds(userId: string): Promise<string[]>,
	/** The organization and every organization below it, limited to the allowed ids (report scope, D-055). */
	descendantsIn(organizationId: string, allowed: string[]): Promise<string[]>,
	isLinked(userId: string, activityId: string): Promise<boolean>,
	list(viewerId: string, organizationIds: string[], query: ListQuery): Promise<{ items: ActivitySummary[], total: number }>,
	find(activityId: string, viewerId: string): Promise<Activity | null>,
	create(actorUserId: string, draft: ActivityDraft, deadline: string | null): Promise<Activity>,
	update(input: UpdateInput): Promise<UpdateOutcome>,
	publish(input: ActivityScoringPublication, check: PublicationCheck): Promise<PublicationOutcome>,
	transition(activityId: string, to: ActivityStatus, expectedVersion: number | null, actorUserId: string): Promise<TransitionOutcome>,
	/** Creates the notifications after the business change is committed; returns how many recipients got one. */
	queueNotices(input: NoticeInput): Promise<number>,
	/** Audit entry for a refused attempt (UC-18 A4, FR-003). Never throws for the caller's flow. */
	recordDenied(actorUserId: string, entityType: string, entityId: string, action: string): Promise<void>,
	listAnnouncements(activityId: string, page: number, limit: number): Promise<{ items: Announcement[], total: number }>,
	createAnnouncement(input: AnnouncementInput): Promise<Announcement>,
	/** Everyone who would be notified for an activity: confirmed and waitlisted registrants plus followers, each once. */
	recipients(activityId: string): Promise<string[]>,
	/** The audited changes of an activity and of its announcements, newest first, refused attempts left out (D-100). */
	history(activityId: string, page: number, limit: number): Promise<{ items: HistoryEntry[], total: number }>,
	announcement(activityId: string, announcementId: string): Promise<Announcement | null>
}

// ---- Lookups and the student read ----

export interface ManagerOrganization {
	organizationId: string,
	name: string,
	type: import('./AdminLookup.ts').OrganizationType,
	/** Level of the caller's own membership in this organization; null when it is in scope only through a membership above it. */
	scopeLevel: 'club' | 'faculty' | 'office' | null,
	parentOrganizationId: string | null,
	via: 'membership' | 'descendant'
}

/** The scope line of the activity list (contract 1.6.0, D-081). */
export interface ManagerScopeSummary {
	label: string,
	childCounts: Partial<Record<import('./AdminLookup.ts').OrganizationType, number>> & Record<'club' | 'faculty' | 'department' | 'student_affairs_office', number>
}

export interface ManagerFaculty {
	facultyId: string,
	code: string,
	name: string
}

export interface ManagerCategory {
	categoryId: string,
	name: string
}

export interface ManagerSemester {
	semesterId: string,
	code: string,
	name: string,
	startDate: string,
	endDate: string,
	isCurrent: boolean
}

export interface ManagerLookupStore {
	/** Only organizations where the person has an active membership. */
	organizations(userId: string): Promise<ManagerOrganization[]>,
	faculties(): Promise<ManagerFaculty[]>,
	/** Active categories only, by name. */
	categories(): Promise<ManagerCategory[]>,
	/** Every semester, newest first. */
	semesterList(): Promise<ManagerSemester[]>
}

export interface StudentActivityDetail {
	activityId: string,
	title: string,
	description: string | null,
	descriptionDoc: RichDocument | null,
	/** Only the downloadable files; inline images are not listed (D-073). */
	files: AttachmentView[],
	status: ActivityStatus,
	organizationName: string,
	registrationOpensAt: string | null,
	registrationClosesAt: string | null,
	cancellationDeadline: string | null,
	capacity: number | null,
	sessions: Session[],
	announcements: Announcement[]
}

export interface ActivityPublicStore {
	/** The activity as this account may see it, or null (draft, never-published cancelled, not eligible, unknown). */
	visible(activityId: string, userId: string): Promise<StudentActivityDetail | null>,
	/** One attachment or inline image of an activity this account may see (same rule as `visible`), or null (D-052, D-073). */
	attachment(activityId: string, attachmentId: string, userId: string): Promise<StoredAttachment | null>
}

// ---- Activity import (UC-18 A11, D-012, D-013, D-015) ----

export interface ImportRowProblem {
	field: string,
	code: string,
	message: string
}

export interface ManagerImportRow {
	rowNumber: number,
	status: 'valid' | 'invalid',
	errors: ImportRowProblem[],
	proposedValues: Record<string, unknown>
}

export interface ManagerImportSession {
	id: string,
	status: 'validated' | 'confirmed' | 'cancelled' | 'expired',
	fileName: string,
	totalRows: number,
	validRows: number,
	invalidRows: number,
	rows: ManagerImportRow[],
	result: { created: number, skipped: number } | null
}

/** What the row validator needs to know, loaded once per file. */
export interface ImportLookups {
	/** Organizations where the importing manager has an active membership. */
	memberOrganizationIds: string[],
	/** Every organization that exists. */
	organizationIds: string[],
	categoryIds: string[],
	facultyIds: string[],
	semesters: SemesterRef[]
}

export type ManagerImportConfirm =
	| { kind: 'ok', session: ManagerImportSession }
	| { kind: 'not_found' }
	| { kind: 'already_confirmed' }
	| { kind: 'cancelled' }
	| { kind: 'expired' };

export interface ManagerImportStore {
	lookups(managerId: string): Promise<ImportLookups>,
	create(input: { fileName: string, rows: ManagerImportRow[], createdByUserId: string, expiresAt: Date }): Promise<ManagerImportSession>,
	/** Only the manager who created the session can read it. */
	get(id: string, createdByUserId: string): Promise<ManagerImportSession | null>,
	cancel(id: string, createdByUserId: string): Promise<'ok' | 'not_found' | 'confirmed'>,
	/** Creates every draft in one transaction (all or none), one audit entry each, and marks the session confirmed. */
	confirm(id: string, createdByUserId: string, drafts: { rowNumber: number, draft: ActivityDraft, deadline: string | null }[]): Promise<ManagerImportConfirm>
}
