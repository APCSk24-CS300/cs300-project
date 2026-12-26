import type { ActivityScoringPublication } from '../../src/services/ActivityPolicyPublisher.ts';
import type { PublicationCheck, PublicationOutcome } from '../../src/types/ManagerActivity.ts';

export const publicationFixture = { semesterId: '1', policyKey: 'fixture', interpretationRevision: 'v1', packageDigest: 'a'.repeat(64), mode: 'participation_only', publicationRef: 'fixture-1', reason: 'Test publication' } as const;
// In-memory stand-in for the Activity Management stores (specs/007-activity-management), so unit and integration tests run without
// PostgreSQL. It follows the same rules as the SQL: scope by the organization tree (D-055) and the ActivityManage link, versions, the closed states, the
// capacity reduction with the displaced registrants, notices created after the change, one notification per person per
// announcement, and an audit entry with every write.
import { imageIdsIn, textToDoc } from '../../src/helper/richDocument.ts';
import type { ActivityAttachmentStore, AttachmentView, CreateAttachmentOutcome, NewAttachment, RemoveAttachmentOutcome, StoredAttachment } from '../../src/types/ActivityAttachment.ts';
import { MAX_FILES, MAX_INLINE_IMAGES } from '../../src/types/ActivityAttachment.ts';
import { allowedTransitions, canTransition } from '../../src/helper/activityRules.ts';
import { bandOf, SCORE_BANDS } from '../../src/helper/reportBands.ts';
import { changeOrigin } from '../../src/helper/parentScope.ts';
import { toHistoryEntry } from '../../src/helper/activityHistory.ts';
import type { ManagerReportStore, ReportQuery } from '../../src/types/ManagerReport.ts';
import type {
	Activity, ActivityDraft, ActivityPublicStore, ActivityStatus, ActivitySummary, Announcement, AnnouncementInput, Displaced, FieldError, ListQuery,
	ImportLookups, ManagerActivityStore, ManagerFaculty, ManagerImportConfirm, ManagerImportRow, ManagerImportSession, ManagerImportStore, ManagerLookupStore,
	ManagerOrganization, ManagerScope, NoticeInput, SemesterRef, Session, StudentActivityDetail,
	TransitionOutcome, UpdateInput, UpdateOutcome
} from '../../src/types/ManagerActivity.ts';
import { FakeAdminAccessStore } from './adminFakes.ts';

export interface WorldRegistration { id: string, activityId: string, userId: string, status: 'confirmed' | 'waitlisted' | 'cancelled' | 'pending_approval' | 'rejected', registeredAt: number, queue: number | null, attendance?: 'attended' | 'absent', verified?: boolean, points?: number }
export interface WorldNotification { userId: string, activityId: string, announcementId: string | null, type: string, message: string }
export interface WorldAudit { actorUserId: string, entityType: string, entityId: string, action: string, reason: string, before?: unknown, after?: unknown, at: string }
interface Rec extends Omit<Activity, 'canManage' | 'confirmedCount' | 'allowedTransitions'> { wasPublished: boolean, createdBy?: string }

const SEMESTERS: SemesterRef[] = [
	{ id: '20261', startsAt: '2026-09-01' }, { id: '20262', startsAt: '2027-02-15' }, { id: '20263', startsAt: '2027-09-01' }
];
/** The organization tree of the fixture (D-055): office 10 > faculty IT 1 > IT Club 3; office 10 > Student Volunteer Network 2; office 10 > faculty B 4 > Club B 5. */
export const ORGS: Record<string, Pick<ManagerOrganization, 'organizationId' | 'name' | 'type'>> = {
	'10': { organizationId: '10', name: 'Student Affairs Office', type: 'student_affairs_office' },
	'1': { organizationId: '1', name: 'Faculty of Information Technology', type: 'faculty' },
	'3': { organizationId: '3', name: 'IT Club', type: 'club' },
	'2': { organizationId: '2', name: 'Student Volunteer Network', type: 'club' },
	'4': { organizationId: '4', name: 'Faculty B', type: 'faculty' },
	'5': { organizationId: '5', name: 'Club B', type: 'club' }
};
export const PARENT: Record<string, string | null> = { '10': null, '1': '10', '3': '1', '2': '10', '4': '10', '5': '4' };
const childrenOf = (id: string): string[] => Object.keys(PARENT).filter(k => PARENT[k] === id);
const subtree = (id: string): string[] => [id, ...childrenOf(id).flatMap(subtree)];
const FACULTIES: ManagerFaculty[] = [
	{ facultyId: 'SEED-FAC-IT', code: 'IT', name: 'Faculty of Information Technology' },
	{ facultyId: 'SEED-FAC-MCS', code: 'MCS', name: 'Faculty of Mathematics and Computer Science' }
];

/**
 * Account ids of the fixture (D-055). M1 is a faculty manager of IT, linked to ACT-1. M2 is also a faculty manager of IT but not linked.
 * M3 has no membership. M4 is a club manager of the Student Volunteer Network (another organization). MC is the club manager of IT Club,
 * MF a faculty manager of IT (its faculty contains IT Club), MO the office manager (every organization, no link).
 */
export const WHO = { m1: 'M1', m2: 'M2', m3: 'M3', m4: 'M4', mc: 'MC', mf: 'MF', mo: 'MO', student: 'S1', otherStudent: 'S2', admin: 'ADMIN' } as const;

const iso = (s: string) => new Date(s).toISOString();
/** A few sections of the training policy (spec 010) for the section field. */
export const POLICY_KEY = 'hcmus-1028-2020-v1';
export const SECTION_TITLES: Record<string, string> = {
	'1.3.4': 'Research meetings, seminars and specialist sessions', '3.3': 'Political, social, cultural and sports education activities', '4.1': 'Voluntary blood donation'
};

export interface WorldAttachment extends StoredAttachment { deleted: boolean }

export class ManagerWorld implements ManagerActivityStore, ManagerLookupStore, ActivityPublicStore {
	activities = new Map<string, Rec>();
	members: { userId: string, orgId: string, level: 'club' | 'faculty' | 'office' | null, ended?: boolean }[] = [
		{ userId: 'M1', orgId: '1', level: 'faculty' }, { userId: 'M2', orgId: '1', level: 'faculty' }, { userId: 'M4', orgId: '2', level: 'club' },
		{ userId: 'MC', orgId: '3', level: 'club' }, { userId: 'MF', orgId: '1', level: 'faculty' }, { userId: 'MO', orgId: '10', level: 'office' }
	];
	links = new Set<string>(['M1|ACT-1', 'M1|ACT-2', 'M1|ACT-DRAFT', 'M4|ACT-OTHER', 'MC|ACT-CLUBA']);
	registrations: WorldRegistration[] = [];
	follows: { userId: string, activityId: string }[] = [{ userId: 'S1', activityId: 'ACT-1' }];
	notifications: WorldNotification[] = [];
	announcements: (Announcement & { author: string })[] = [];
	audit: WorldAudit[] = [];
	students: Record<string, { facultyId: string, enrollmentYear: number }> = { S1: { facultyId: 'SEED-FAC-IT', enrollmentYear: 2024 }, S2: { facultyId: 'SEED-FAC-MCS', enrollmentYear: 2022 } };
	failNotices = false;
	failStore = false;
	private nextId = 100;
	private nextSession = 1;
	private clock = 0;

	static default(): ManagerWorld {
		const w = new ManagerWorld();
		const base = {
			description: 'Open day', categoryId: '1', topic: 'neither' as const, semesterId: '20261', secondSemesterId: null, scoringSemesterId: '20261',
			eligibility: { enrollmentYears: [], facultyIds: [] }, registrationOpensAt: iso('2026-12-01T08:00:00+07:00'), registrationClosesAt: iso('2026-12-10T08:00:00+07:00'),
			waitlistEnabled: true, capacity: 3, minAttendedSessions: null, version: 1, createdAt: iso('2026-11-20T08:00:00+07:00'), updatedAt: iso('2026-11-20T08:00:00+07:00')
		};
		const session = (n: number): Session => ({ sessionId: String(w.nextSession++), startsAt: iso(`2026-12-${15 + n}T09:00:00+07:00`), endsAt: iso(`2026-12-${15 + n}T12:00:00+07:00`), accessMode: 'offline', location: 'Hall A', accessLink: null, capacity: null });
		const mk = (id: string, org: string, title: string, status: ActivityStatus, extra: Partial<Rec> = {}): void => {
			w.activities.set(id, { ...base, activityId: id, organizationId: org, title, status, sessions: [session(0)], cancellationDeadline: iso('2026-12-12T09:00:00+07:00'), wasPublished: status !== 'draft', ...extra });
		};
		mk('ACT-1', '1', 'Open Day', 'published');
		mk('ACT-2', '1', 'Research Skills Bootcamp', 'published', { waitlistEnabled: false, capacity: 2 });
		mk('ACT-DRAFT', '1', 'Draft workshop', 'draft', { description: null, categoryId: null, semesterId: null, scoringSemesterId: null, registrationOpensAt: null, registrationClosesAt: null, sessions: [], cancellationDeadline: null });
		mk('ACT-DONE', '1', 'Finished event', 'completed');
		mk('ACT-ONGOING', '1', 'Running event', 'ongoing');
		mk('ACT-RESTRICTED', '1', 'IT year 2024 only', 'published', { eligibility: { enrollmentYears: [2024], facultyIds: ['SEED-FAC-IT'] } });
		mk('ACT-OTHER', '2', 'Other department event', 'published');
		mk('ACT-CLUBA', '3', 'IT Club meetup', 'published');
		mk('ACT-CLUBB', '5', 'Club B meetup', 'published');
		mk('ACT-FACB', '4', 'Faculty B seminar', 'published');
		mk('ACT-CANCELLED-DRAFT', '1', 'Dropped draft', 'cancelled', { wasPublished: false });
		let t = 0;
		const reg = (activityId: string, userId: string, status: WorldRegistration['status']) => w.registrations.push({ id: `R${w.registrations.length + 1}`, activityId, userId, status, registeredAt: ++t, queue: status === 'waitlisted' ? 10 + t : null });
		reg('ACT-1', 'S1', 'confirmed'); reg('ACT-1', 'S2', 'confirmed'); reg('ACT-1', 'S3', 'confirmed');
		Object.assign(w.registrations[0]!, { attendance: 'attended', verified: true, points: 85 });
		Object.assign(w.registrations[1]!, { attendance: 'attended' });
		Object.assign(w.registrations[2]!, { attendance: 'absent' }); reg('ACT-1', 'S4', 'waitlisted'); reg('ACT-1', 'S5', 'cancelled'); reg('ACT-1', 'S6', 'rejected');
		reg('ACT-2', 'S1', 'confirmed'); reg('ACT-2', 'S2', 'confirmed');
		return w;
	}

	/** Permission and account state for the access chain: managers hold both manager permissions, students none, the administrator the admin ones. */
	accessStore(): FakeAdminAccessStore {
		const manager = { roles: ['manager' as const], permissions: ['activity.manage', 'activity.reports.view'] };
		return new FakeAdminAccessStore({
			M1: manager, M2: manager, M3: manager, M4: manager, MC: manager, MF: manager, MO: manager,
			S1: { roles: ['student'], permissions: ['registration.create'] }, S2: { roles: ['student'], permissions: ['registration.create'] },
			ADMIN: { roles: ['administrator'], permissions: ['users.manage', 'roles.manage', 'audit.read', 'criteria.manage', 'reports.view'] }
		});
	}

	private guard() { if (this.failStore) throw new Error('db down'); }
	private count(activityId: string, status: WorldRegistration['status']) { return this.registrations.filter(r => r.activityId === activityId && r.status === status).length; }
	private tick() { return new Date(Date.UTC(2026, 11, 1, 0, 0, ++this.clock)).toISOString(); }
	private view(r: Rec, viewer: string): Activity {
		const { wasPublished: _w, ...rest } = r;
		const rows = this.live(r.activityId);
		return { ...structuredClone(rest), files: rows.filter(a => !a.isInline).map(a => this.strip(a)), inlineImages: rows.filter(a => a.isInline).map(a => this.strip(a)), descriptionDoc: rest.descriptionDoc ?? (rest.description ? textToDoc(rest.description) : null), canManage: this.links.has(`${viewer}|${r.activityId}`), confirmedCount: this.count(r.activityId, 'confirmed'), allowedTransitions: allowedTransitions(r.status) };
	}
	private log(actorUserId: string, entityType: string, entityId: string, action: string, reason: string, before?: unknown, after?: unknown) {
		this.audit.push({ actorUserId, entityType, entityId, action, reason, before, after, at: this.tick() });
	}

	/** Where a change comes from, as the repository reads it inside the writing transaction (D-099). */
	origin(userId: string, activityId: string) {
		const chain: { organizationId: string, name: string }[] = [];
		for (let id: string | null | undefined = this.activities.get(activityId)?.organizationId; id; id = PARENT[id]) chain.push({ organizationId: id, name: ORGS[id]!.name });
		const mine = this.members.filter(m => m.userId === userId && m.level !== null && !m.ended).map(m => ({ organizationId: m.orgId, name: ORGS[m.orgId]!.name, level: m.level! }));
		return changeOrigin(mine, chain);
	}

	async history(activityId: string, page: number, limit: number) {
		this.guard();
		const all = this.audit.map((a, i) => ({ a, i })).filter(({ a }) => a.action !== 'access_denied'
			&& ((a.entityType === 'Activity' && a.entityId === activityId) || (a.entityType === 'ActivityAnnouncement' && (a.after as any)?.activityId === activityId))).reverse();
		return {
			total: all.length,
			items: all.slice((page - 1) * limit, page * limit).map(({ a, i }) => toHistoryEntry({ entryId: String(i + 1), occurredAt: a.at, action: a.action, reason: a.reason, actorName: `Name of ${a.actorUserId}`, before: (a.before ?? null) as any, after: (a.after ?? null) as any }))
		};
	}

	/** The non-deleted inline images per activity; a test fills it (the attachment store itself comes with phase 11). */
	inlineImages = new Map<string, Set<string>>();
	async inlineImageIds(activityId: string) {
		const ids = new Set(this.inlineImages.get(activityId) ?? []);
		for (const a of this.attachments) if (a.activityId === activityId && a.isInline && !a.deleted) ids.add(a.attachmentId);
		return ids;
	}

	// ---- attachments live in `attach` (the rules of ActivityAttachmentRepository); the world only lists them in its reads ----
	attach = new AttachmentFake(this);
	get attachments() { return this.attach.attachments; }
	private live(activityId: string) { return this.attach.live(activityId); }
	private strip(a: WorldAttachment): AttachmentView { return this.attach.strip(a); }
	/** The same rules as the public store: the activity must be visible to the account. */
	async attachment(activityId: string, attachmentId: string, userId: string): Promise<StoredAttachment | null> {
		if (!(await this.visible(activityId, userId))) return null;
		return this.attach.find(activityId, attachmentId);
	}
	/** Hands the audit log and the clock to the attachment fake. */
	record(actorUserId: string, entityType: string, entityId: string, action: string, reason: string, before?: unknown, after?: unknown) { this.log(actorUserId, entityType, entityId, action, reason, before, after); }
	stamp() { return this.tick(); }
	check() { this.guard(); }
	async semesters() { this.guard(); return SEMESTERS.map(s => ({ ...s })); }
	async unknownReferences(draft: ActivityDraft): Promise<FieldError[]> {
		this.guard();
		const out: FieldError[] = [];
		if (draft.categoryId && !['1', '2'].includes(draft.categoryId)) out.push({ field: 'categoryId', code: 'INVALID_VALUE', message: 'This category does not exist' });
		for (const f of ['semesterId', 'secondSemesterId', 'scoringSemesterId'] as const) {
			const v = draft[f];
			if (v && !SEMESTERS.some(s => s.id === v)) out.push({ field: f, code: 'INVALID_VALUE', message: 'This semester does not exist' });
		}
		const t = draft.trainingSection;
		if (t && (t.policyKey !== POLICY_KEY || !SECTION_TITLES[t.sectionKey])) out.push({ field: 'trainingSection.sectionKey', code: 'INVALID_VALUE', message: 'This training policy section does not exist' });
		(draft.eligibility?.facultyIds ?? []).forEach((f, i) => { if (!FACULTIES.some(x => x.facultyId === f)) out.push({ field: `eligibility.facultyIds[${i}]`, code: 'INVALID_VALUE', message: 'This faculty does not exist' }); });
		return out;
	}
	async scopeFor(userId: string): Promise<ManagerScope> {
		this.guard();
		const mine = this.members.filter(m => m.userId === userId && m.level !== null && !m.ended);
		if (mine.some(m => m.level === 'office')) return { organizationIds: Object.keys(ORGS).sort(), office: true };
		const ids = new Set<string>();
		for (const m of mine) for (const id of (m.level === 'faculty' ? subtree(m.orgId) : [m.orgId])) ids.add(id);
		return { organizationIds: [...ids].sort(), office: false };
	}
	async memberOrganizationIds(userId: string) { return (await this.scopeFor(userId)).organizationIds; }
	async descendantsIn(organizationId: string, allowed: string[]) { this.guard(); return subtree(organizationId).filter(id => allowed.includes(id)).sort(); }
	async isLinked(userId: string, activityId: string) { this.guard(); return this.links.has(`${userId}|${activityId}`); }

	async list(viewerId: string, organizationIds: string[], q: ListQuery): Promise<{ items: ActivitySummary[], total: number }> {
		this.guard();
		const all = [...this.activities.values()].filter(a => organizationIds.includes(a.organizationId) && (!q.status || a.status === q.status)
			&& (!q.organizationId || a.organizationId === q.organizationId) && (!q.q || a.title.toLowerCase().includes(q.q.toLowerCase()))
			&& (!q.linkedOnly || this.links.has(`${viewerId}|${a.activityId}`)) && (!q.createdByViewer || a.createdBy === viewerId));
		const items = all.slice((q.page - 1) * q.limit, q.page * q.limit).map(a => ({
			activityId: a.activityId, title: a.title, status: a.status, organizationId: a.organizationId, organizationName: ORGS[a.organizationId]!.name,
			startsAt: a.sessions[0]?.startsAt ?? null, registrationOpensAt: a.registrationOpensAt, registrationClosesAt: a.registrationClosesAt, capacity: a.capacity,
			confirmedCount: this.count(a.activityId, 'confirmed'), canManage: this.links.has(`${viewerId}|${a.activityId}`), version: a.version
		}));
		return { items, total: all.length };
	}

	async find(activityId: string, viewerId: string) { this.guard(); const r = this.activities.get(activityId); return r ? this.view(r, viewerId) : null; }

	private applySessions(rec: Rec, sessions: NonNullable<ActivityDraft['sessions']>) {
		const old = new Map(rec.sessions.map(s => [s.sessionId, s]));
		rec.sessions = sessions.map(s => {
			const id = (s as { sessionId?: string }).sessionId;
			return { sessionId: id && old.has(id) ? id : String(this.nextSession++), startsAt: iso(s.startsAt), endsAt: iso(s.endsAt), accessMode: s.accessMode, location: s.location?.trim() || null, accessLink: s.accessLink?.trim() || null, capacity: s.capacity ?? null };
		});
	}

	async create(actorUserId: string, draft: ActivityDraft, deadline: string | null): Promise<Activity> {
		this.guard();
		const id = `ACT-NEW-${this.nextId++}`;
		const rec: Rec = {
			activityId: id, title: draft.title!.trim(), description: draft.description?.trim() || null, descriptionDoc: draft.descriptionDoc ?? (draft.description?.trim() ? textToDoc(draft.description.trim()) : null), status: 'draft', organizationId: draft.organizationId!, categoryId: draft.categoryId ?? null,
			topic: draft.topic ?? 'neither', semesterId: draft.semesterId ?? null, secondSemesterId: draft.secondSemesterId ?? null, scoringSemesterId: draft.scoringSemesterId ?? null,
			eligibility: { enrollmentYears: [...(draft.eligibility?.enrollmentYears ?? [])], facultyIds: [...(draft.eligibility?.facultyIds ?? [])] },
			registrationOpensAt: draft.registrationOpensAt ? iso(draft.registrationOpensAt) : null, registrationClosesAt: draft.registrationClosesAt ? iso(draft.registrationClosesAt) : null,
			cancellationDeadline: deadline, waitlistEnabled: draft.waitlistEnabled === true, capacity: draft.capacity ?? null, minAttendedSessions: draft.minAttendedSessions ?? null,
			sessions: [], version: 1, createdAt: this.tick(), updatedAt: this.tick(), wasPublished: false,
			trainingSection: draft.trainingSection ? { ...draft.trainingSection, reason: draft.trainingSection.reason.trim(), title: SECTION_TITLES[draft.trainingSection.sectionKey] ?? null, classification: 'proposed' } : null
		};
		this.applySessions(rec, draft.sessions ?? []);
		rec.createdBy = actorUserId;
		this.activities.set(id, rec);
		this.links.add(`${actorUserId}|${id}`);
		this.log(actorUserId, 'Activity', id, 'activity.create', 'Draft created', undefined, { title: rec.title, ...this.origin(actorUserId, id) });
		return this.view(rec, actorUserId);
	}

	async update(input: UpdateInput): Promise<UpdateOutcome> {
		this.guard();
		const rec = this.activities.get(input.activityId);
		if (!rec) return { kind: 'not_found' };
		const viewer = input.actorUserId;
		if (input.expectedVersion !== null && input.expectedVersion !== rec.version) return { kind: 'precondition_failed', current: this.view(rec, viewer) };
		if (rec.status === 'completed' || rec.status === 'cancelled') return { kind: 'closed', status: rec.status };
		const next = input.next;
		const capacity = next.capacity === undefined ? rec.capacity : next.capacity;
		const confirmed = this.count(rec.activityId, 'confirmed');
		const excess = capacity !== null && confirmed > capacity ? confirmed - capacity : 0;
		if (excess > 0 && !input.confirmCapacityReduction) return { kind: 'capacity_confirmation_required', confirmedCount: confirmed, excessCount: excess };

		const before = this.view(rec, viewer);
		const beforeSchedule = JSON.stringify(rec.sessions.map(s => [s.startsAt, s.endsAt, s.location, s.accessMode, s.accessLink]));
		if (next.title !== undefined) rec.title = next.title.trim();
		if (next.description !== undefined) rec.description = next.description?.trim() || null;
		if (next.descriptionDoc !== undefined) rec.descriptionDoc = next.descriptionDoc;
		else if (next.description !== undefined) rec.descriptionDoc = rec.description ? textToDoc(rec.description) : null;
		if (next.categoryId !== undefined) rec.categoryId = next.categoryId;
		if (next.topic !== undefined) rec.topic = next.topic;
		if (next.trainingSection !== undefined) {
			const t = next.trainingSection;
			const same = t && rec.trainingSection && rec.trainingSection.sectionKey === t.sectionKey && rec.trainingSection.policyKey === t.policyKey;
			rec.trainingSection = t ? { ...t, reason: t.reason.trim(), title: SECTION_TITLES[t.sectionKey] ?? null, classification: same ? rec.trainingSection!.classification : 'proposed' } : null;
		}
		if (next.semesterId !== undefined) rec.semesterId = next.semesterId;
		if (next.secondSemesterId !== undefined) rec.secondSemesterId = next.secondSemesterId;
		if (next.scoringSemesterId !== undefined) rec.scoringSemesterId = next.scoringSemesterId;
		if (next.registrationOpensAt !== undefined) rec.registrationOpensAt = next.registrationOpensAt ? iso(next.registrationOpensAt) : null;
		if (next.registrationClosesAt !== undefined) rec.registrationClosesAt = next.registrationClosesAt ? iso(next.registrationClosesAt) : null;
		if (next.waitlistEnabled !== undefined) rec.waitlistEnabled = next.waitlistEnabled;
		if (next.minAttendedSessions !== undefined) rec.minAttendedSessions = next.minAttendedSessions;
		if (next.eligibility !== undefined) rec.eligibility = { enrollmentYears: [...next.eligibility.enrollmentYears], facultyIds: [...next.eligibility.facultyIds] };
		rec.capacity = capacity;
		if (next.sessions !== undefined) this.applySessions(rec, next.sessions);
		rec.cancellationDeadline = input.deadline;
		rec.version += 1;
		rec.updatedAt = this.tick();

		const displaced: Displaced[] = [];
		if (excess > 0) {
			const confirmedRows = this.registrations.filter(r => r.activityId === rec.activityId && r.status === 'confirmed').sort((a, b) => b.registeredAt - a.registeredAt).slice(0, excess).reverse();
			const base = Math.min(1, ...this.registrations.map(r => r.queue ?? Infinity).filter(Number.isFinite));
			confirmedRows.forEach((r, i) => {
				if (rec.waitlistEnabled) { r.status = 'waitlisted'; r.queue = base - (confirmedRows.length - i); displaced.push({ userId: r.userId, registrationId: r.id, to: 'waitlisted' }); }
				else { r.status = 'cancelled'; displaced.push({ userId: r.userId, registrationId: r.id, to: 'cancelled' }); }
			});
		}
		const after = this.view(rec, viewer);
		const changed = ['title', 'description', 'categoryId', 'topic', 'semesterId', 'secondSemesterId', 'scoringSemesterId', 'registrationOpensAt', 'registrationClosesAt', 'waitlistEnabled', 'capacity', 'minAttendedSessions', 'eligibility', 'sessions']
			.filter(k => JSON.stringify((before as any)[k]) !== JSON.stringify((after as any)[k]));
		this.log(viewer, 'Activity', rec.activityId, 'activity.update', 'Activity edited', Object.fromEntries(changed.map(k => [k, (before as any)[k]])), { ...Object.fromEntries(changed.map(k => [k, (after as any)[k]])), ...this.origin(viewer, rec.activityId) });
		if (displaced.length > 0) this.log(viewer, 'Activity', rec.activityId, 'activity.capacity_reduction_confirmed', 'Capacity reduced below the confirmed count', { capacity: before.capacity, confirmed }, { capacity, displaced, ...this.origin(viewer, rec.activityId) });
		const afterSchedule = JSON.stringify(rec.sessions.map(s => [s.startsAt, s.endsAt, s.location, s.accessMode, s.accessLink]));
		return { kind: 'ok', activity: after, displaced, changed, scheduleChanged: beforeSchedule !== afterSchedule };
	}

	private readonly publications = new Map<string, string>();

	async publish(input: ActivityScoringPublication, check: PublicationCheck): Promise<PublicationOutcome> {
		const current = await this.find(input.activityId, input.actor);
		if (!current) return { kind: 'not_found' };
		if (!current.canManage) return { kind: 'forbidden' };
		const fingerprint = JSON.stringify(input);
		if (this.publications.get(input.activityId) === fingerprint) return { kind: 'ok', activity: current, previous: 'draft' };
		if (current.status !== 'draft') return { kind: 'invalid_transition', status: current.status };
		if (current.version !== input.expectedActivityVersion) return { kind: 'precondition_failed', current };
		const errors = check(current, await this.semesters());
		if (errors.length) return { kind: 'not_publishable', errors };
		const result = await this.transition(input.activityId, 'published', input.expectedActivityVersion, input.actor);
		if (result.kind === 'ok') this.publications.set(input.activityId, fingerprint);
		return result;
	}

	async transition(activityId: string, to: ActivityStatus, expectedVersion: number | null, actorUserId: string): Promise<TransitionOutcome> {
		this.guard();
		const rec = this.activities.get(activityId);
		if (!rec) return { kind: 'not_found' };
		if (expectedVersion !== null && expectedVersion !== rec.version) return { kind: 'precondition_failed', current: this.view(rec, actorUserId) };
		if (!canTransition(rec.status, to)) return { kind: 'invalid_transition', status: rec.status };
		const previous = rec.status;
		rec.status = to; rec.version += 1; rec.updatedAt = this.tick();
		if (to === 'published') rec.wasPublished = true;
		this.log(actorUserId, 'Activity', activityId, to === 'published' ? 'activity.publish' : 'activity.transition', `Status ${previous} to ${to}`, { status: previous }, { status: to, ...this.origin(actorUserId, activityId) });
		return { kind: 'ok', activity: this.view(rec, actorUserId), previous };
	}

	async recipients(activityId: string) {
		this.guard();
		return [...new Set([...this.registrations.filter(r => r.activityId === activityId && (r.status === 'confirmed' || r.status === 'waitlisted')).map(r => r.userId), ...this.follows.filter(f => f.activityId === activityId).map(f => f.userId)])].sort();
	}

	async queueNotices(input: NoticeInput): Promise<number> {
		if (this.failNotices) throw new Error('notification service down');
		const people = input.userIds ?? await this.recipients(input.activityId);
		for (const userId of people) {
			if (input.announcementId && this.notifications.some(n => n.userId === userId && n.announcementId === input.announcementId)) continue;
			this.notifications.push({ userId, activityId: input.activityId, announcementId: input.announcementId ?? null, type: input.type, message: input.message });
		}
		return people.length;
	}

	async recordDenied(actorUserId: string, entityType: string, entityId: string, action: string) { this.log(actorUserId, entityType, entityId, 'access_denied', `Refused: ${action}`); }

	async listAnnouncements(activityId: string, page: number, limit: number) {
		this.guard();
		const all = this.announcements.filter(a => a.activityId === activityId).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || Number(b.announcementId) - Number(a.announcementId));
		return { items: all.slice((page - 1) * limit, page * limit).map(({ author: _a, ...a }) => a), total: all.length };
	}
	async announcement(activityId: string, announcementId: string) {
		const a = this.announcements.find(x => x.activityId === activityId && x.announcementId === announcementId);
		if (!a) return null;
		const { author: _a, ...rest } = a;
		return rest;
	}
	async createAnnouncement(input: AnnouncementInput): Promise<Announcement> {
		this.guard();
		const a = { announcementId: String(this.announcements.length + 1), activityId: input.activityId, title: input.title.trim(), message: input.message.trim(), bodyDoc: input.bodyDoc ?? textToDoc(input.message.trim()), publishedAt: this.tick(), authorName: 'Test manager', author: input.actorUserId };
		this.announcements.push(a);
		this.log(input.actorUserId, 'ActivityAnnouncement', a.announcementId, 'announcement.publish', 'Announcement published', undefined, { activityId: input.activityId, title: a.title, ...this.origin(input.actorUserId, input.activityId) });
		const { author: _a, ...rest } = a;
		return rest;
	}

	async organizations(userId: string): Promise<ManagerOrganization[]> {
		const own = new Map(this.members.filter(m => m.userId === userId && m.level && !m.ended).map(m => [m.orgId, m.level!]));
		return (await this.scopeFor(userId)).organizationIds.map(id => ({ ...ORGS[id]!, scopeLevel: own.get(id) ?? null, parentOrganizationId: PARENT[id] ?? null, via: own.has(id) ? 'membership' as const : 'descendant' as const }))
			.sort((a, b) => a.name.localeCompare(b.name));
	}
	async faculties() { this.guard(); return FACULTIES.map(f => ({ ...f })); }
	async categories() { this.guard(); return [{ categoryId: '1', name: 'Academic Workshop' }, { categoryId: '2', name: 'Community Service' }]; }
	async semesterList() {
		this.guard();
		return [...SEMESTERS].reverse().map(s => ({ semesterId: s.id, code: `${s.id.slice(-1)}${s.id.slice(0, 4)}`, name: `Semester ${s.id.slice(-1)}, ${s.id.slice(0, 4)}-${Number(s.id.slice(0, 4)) + 1}`, startDate: s.startsAt, endDate: s.startsAt, isCurrent: s.id === '20261' }));
	}

	async visible(activityId: string, userId: string): Promise<StudentActivityDetail | null> {
		this.guard();
		const r = this.activities.get(activityId);
		if (!r || r.status === 'draft' || (r.status === 'cancelled' && !r.wasPublished)) return null;
		const s = this.students[userId];
		if (r.eligibility.facultyIds.length > 0 && !(s && r.eligibility.facultyIds.includes(s.facultyId))) return null;
		if (r.eligibility.enrollmentYears.length > 0 && !(s && r.eligibility.enrollmentYears.includes(s.enrollmentYear))) return null;
		return {
			activityId, title: r.title, description: r.description, descriptionDoc: r.descriptionDoc ?? (r.description ? textToDoc(r.description) : null), files: this.live(activityId).filter(a => !a.isInline).map(a => this.strip(a)), status: r.status, organizationName: ORGS[r.organizationId]!.name, registrationOpensAt: r.registrationOpensAt,
			registrationClosesAt: r.registrationClosesAt, cancellationDeadline: r.cancellationDeadline, capacity: r.capacity, sessions: structuredClone(r.sessions),
			announcements: (await this.listAnnouncements(activityId, 1, 1000)).items
		};
	}
}

/**
 * In-memory stand-in for the manager's activity import store (spec 007 D-015): its own sessions, creator-scoped, and a confirm that creates
 * every draft through the world or none (the world is restored when a row fails).
 */
export class ManagerImportFake implements ManagerImportStore {
	imports = new Map<string, { session: ManagerImportSession, createdBy: string, expiresAt: number }>();
	/** Make the n-th draft of a confirm fail (1-based), to prove the import is all or nothing. */
	failAt = 0;
	private readonly world: ManagerWorld;
	private next = 1;

	constructor(world: ManagerWorld) {
		this.world = world;
	}

	async lookups(managerId: string): Promise<ImportLookups> {
		return {
			memberOrganizationIds: await this.world.memberOrganizationIds(managerId), organizationIds: Object.keys(ORGS), categoryIds: ['1', '2'],
			facultyIds: FACULTIES.map(f => f.facultyId), semesters: await this.world.semesters()
		};
	}

	async create(input: { fileName: string, rows: ManagerImportRow[], createdByUserId: string, expiresAt: Date }): Promise<ManagerImportSession> {
		const valid = input.rows.filter(r => r.status === 'valid').length;
		const session: ManagerImportSession = {
			id: `00000000-0000-4000-8000-${String(this.next++).padStart(12, '0')}`, status: 'validated', fileName: input.fileName, totalRows: input.rows.length,
			validRows: valid, invalidRows: input.rows.length - valid, rows: input.rows, result: null
		};
		this.imports.set(session.id, { session, createdBy: input.createdByUserId, expiresAt: input.expiresAt.getTime() });
		return structuredClone(session);
	}

	async get(id: string, createdByUserId: string): Promise<ManagerImportSession | null> {
		const e = this.imports.get(id);
		if (!e || e.createdBy !== createdByUserId) return null;
		return structuredClone({ ...e.session, status: e.session.status === 'validated' && Date.now() >= e.expiresAt ? 'expired' as const : e.session.status });
	}

	async cancel(id: string, createdByUserId: string): Promise<'ok' | 'not_found' | 'confirmed'> {
		const e = this.imports.get(id);
		if (!e || e.createdBy !== createdByUserId) return 'not_found';
		if (e.session.status === 'confirmed') return 'confirmed';
		e.session.status = 'cancelled';
		return 'ok';
	}

	async confirm(id: string, createdByUserId: string, drafts: { rowNumber: number, draft: ActivityDraft, deadline: string | null }[]): Promise<ManagerImportConfirm> {
		const e = this.imports.get(id);
		if (!e || e.createdBy !== createdByUserId) return { kind: 'not_found' };
		if (e.session.status === 'confirmed') return { kind: 'already_confirmed' };
		if (e.session.status === 'cancelled') return { kind: 'cancelled' };
		if (Date.now() >= e.expiresAt) return { kind: 'expired' };
		const w = this.world;
		const snapshot = { activities: new Map([...w.activities].map(([k, v]) => [k, structuredClone(v)])), links: new Set(w.links), audit: [...w.audit] };
		try {
			let n = 0;
			for (const row of drafts) {
				n += 1;
				if (this.failAt === n) throw new Error('insert failed');
				await w.create(createdByUserId, row.draft, row.deadline);
				const last = w.audit[w.audit.length - 1]!;
				last.action = 'activity.import_create';
				last.reason = `Imported from ${e.session.fileName} (import ${id}, row ${row.rowNumber})`;
			}
		} catch (err) {
			w.activities = snapshot.activities; w.links = snapshot.links; w.audit = snapshot.audit;
			throw err;
		}
		e.session = { ...e.session, status: 'confirmed', result: { created: drafts.length, skipped: e.session.totalRows - drafts.length } };
		return { kind: 'ok', session: structuredClone(e.session) };
	}
}

/**
 * In-memory report aggregates over the same world (spec 007 UC-20): the same definitions as the SQL (period by the first session start in
 * Vietnam time, activities without a session by their registration opening, separate status counts, verified rows only).
 */
export class ManagerReportFake implements ManagerReportStore {
	/** Make the next aggregation fail, to prove an error is shown and never stale or zero values. */
	fail = false;
	calls = 0;
	private readonly world: ManagerWorld;

	constructor(world: ManagerWorld) {
		this.world = world;
	}

	private inPeriod(q: ReportQuery) {
		if (this.fail) throw new Error('aggregation failed');
		this.calls += 1;
		const from = Date.parse(`${q.from}T00:00:00+07:00`);
		const to = Date.parse(`${q.to}T00:00:00+07:00`) + 24 * 3_600_000;
		return [...this.world.activities.values()].filter(a => {
			if (q.scope === 'department' ? !(q.organizationIds ?? [q.organizationId]).includes(a.organizationId) : a.activityId !== q.activityId) return false;
			const anchor = a.sessions.length > 0 ? Math.min(...a.sessions.map(s => Date.parse(s.startsAt))) : a.registrationOpensAt ? Date.parse(a.registrationOpensAt) : Number.NaN;
			return anchor >= from && anchor < to;
		}).sort((x, y) => x.title.localeCompare(y.title) || x.activityId.localeCompare(y.activityId));
	}

	async activities(q: ReportQuery) {
		const list = this.inPeriod(q);
		const byStatus: Record<string, number> = {};
		for (const a of list) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
		return { totals: { activities: list.length, sessions: list.reduce((n, a) => n + a.sessions.length, 0) }, byStatus, breakdown: list.map(a => ({ activityId: a.activityId, title: a.title, status: a.status })) };
	}

	async registrations(q: ReportQuery) {
		const list = this.inPeriod(q);
		const regs = (id: string) => this.world.registrations.filter(r => r.activityId === id);
		const breakdown = list.map(a => ({
			activityId: a.activityId, title: a.title, confirmed: regs(a.activityId).filter(r => r.status === 'confirmed').length, waitlisted: regs(a.activityId).filter(r => r.status === 'waitlisted').length,
			cancelled: regs(a.activityId).filter(r => r.status === 'cancelled').length, attended: regs(a.activityId).filter(r => r.attendance === 'attended').length,
			absent: regs(a.activityId).filter(r => r.attendance === 'absent').length, verified: regs(a.activityId).filter(r => r.verified).length
		}));
		const all = list.flatMap(a => regs(a.activityId));
		const total = (f: (b: typeof breakdown[number]) => number) => breakdown.reduce((n, b) => n + f(b), 0);
		return {
			registrations: { confirmed: total(b => b.confirmed), waitlisted: total(b => b.waitlisted), cancelled: total(b => b.cancelled), pendingApproval: all.filter(r => r.status === 'pending_approval').length, rejected: all.filter(r => r.status === 'rejected').length },
			attendance: { attended: total(b => b.attended), absent: total(b => b.absent) }, participation: { verified: total(b => b.verified) }, breakdown
		};
	}

	async trainingScores(q: ReportQuery) {
		const list = this.inPeriod(q);
		const regs = list.flatMap(a => this.world.registrations.filter(r => r.activityId === a.activityId && r.status === 'confirmed'));
		const awards = regs.filter(r => r.verified && r.points != null);
		const byStudent = new Map<string, number>();
		for (const r of awards) byStudent.set(r.userId, (byStudent.get(r.userId) ?? 0) + (r.points ?? 0));
		const counts = new Map<string, number>();
		for (const total of byStudent.values()) counts.set(bandOf(total), (counts.get(bandOf(total)) ?? 0) + 1);
		const coverage = { scored:byStudent.size,confirmedZero:[...byStudent.values()].filter(total => total === 0).length,incomplete:0,unavailable:0,
			noRecords:new Set(regs.map(r => r.userId)).size-byStudent.size,notAssessed:0 };
		return { verifiedAwards:awards.length,coverage,distribution:SCORE_BANDS.map(b => ({ band:b.range,students:counts.get(b.range) ?? 0 })) };
	}
}

/** In-memory stand-in for the attachment file storage: random keys, bytes in a map. */
export class MemoryFileStorage {
	files = new Map<string, Buffer>();
	private n = 0;
	fail = false;
	async save(bytes: Buffer): Promise<string> {
		if (this.fail) throw new Error('disk full');
		const key = `00000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;
		this.files.set(key, Buffer.from(bytes));
		return key;
	}
	async read(key: string): Promise<Buffer | null> { return this.files.get(key) ?? null; }
	async remove(key: string): Promise<void> { this.files.delete(key); }
}

/** In-memory attachment store with the rules of ActivityAttachmentRepository (status, both caps, in-use inline images, soft delete, audit). */
export class AttachmentFake implements ActivityAttachmentStore {
	attachments: WorldAttachment[] = [];
	private nextAttachment = 1;
	private readonly world: ManagerWorld;

	constructor(world: ManagerWorld) {
		this.world = world;
	}

	live(activityId: string) { return this.attachments.filter(a => a.activityId === activityId && !a.deleted); }
	strip(a: WorldAttachment): AttachmentView { const { activityId: _a, storageKey: _k, deleted: _d, ...view } = a; return view; }
	async list(activityId: string) {
		this.world.check();
		const rows = this.live(activityId);
		return { files: rows.filter(a => !a.isInline).map(a => this.strip(a)), inlineImages: rows.filter(a => a.isInline).map(a => this.strip(a)) };
	}
	async find(activityId: string, attachmentId: string): Promise<StoredAttachment | null> {
		this.world.check();
		const a = this.live(activityId).find(x => x.attachmentId === attachmentId);
		if (!a) return null;
		const { deleted: _d, ...rest } = a;
		return { ...rest };
	}
	async create(input: NewAttachment): Promise<CreateAttachmentOutcome> {
		this.world.check();
		const rec = this.world.activities.get(input.activityId);
		if (!rec) return { kind: 'not_found' };
		if (!['draft', 'published', 'ongoing'].includes(rec.status)) return { kind: 'closed', status: rec.status };
		const rows = this.live(input.activityId);
		if (input.isInline ? rows.filter(r => r.isInline).length >= MAX_INLINE_IMAGES : rows.filter(r => !r.isInline).length >= MAX_FILES) {
			return input.isInline ? { kind: 'limit', what: 'inline images', max: MAX_INLINE_IMAGES } : { kind: 'limit', what: 'files', max: MAX_FILES };
		}
		const a: WorldAttachment = {
			attachmentId: String(this.nextAttachment++), activityId: input.activityId, fileName: input.fileName, mimeType: input.mimeType, sizeBytes: input.sizeBytes,
			isInline: input.isInline, createdAt: this.world.stamp(), uploadedByName: 'Test manager', storageKey: input.storageKey, deleted: false
		};
		this.attachments.push(a);
		this.world.record(input.actorUserId, 'Activity', input.activityId, 'activity.attachment_upload', 'Attachment uploaded', undefined,
			{ attachmentId: a.attachmentId, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, isInline: a.isInline, ...this.world.origin(input.actorUserId, input.activityId) });
		return { kind: 'ok', attachment: this.strip(a) };
	}
	async remove(input: { activityId: string, attachmentId: string, actorUserId: string }): Promise<RemoveAttachmentOutcome> {
		this.world.check();
		const rec = this.world.activities.get(input.activityId);
		if (!rec) return { kind: 'not_found' };
		const a = this.live(input.activityId).find(x => x.attachmentId === input.attachmentId);
		if (!a) return { kind: 'not_found' };
		if (!['draft', 'published', 'ongoing'].includes(rec.status)) return { kind: 'closed', status: rec.status };
		if (a.isInline) {
			if (['published', 'ongoing', 'completed'].includes(rec.status) && imageIdsIn(rec.descriptionDoc).includes(a.attachmentId)) return { kind: 'in_use', where: 'the description of this activity' };
			const ann = this.world.announcements.find(x => x.activityId === input.activityId && imageIdsIn(x.bodyDoc).includes(a.attachmentId));
			if (ann) return { kind: 'in_use', where: `the announcement "${ann.title}"` };
		}
		a.deleted = true;
		this.world.record(input.actorUserId, 'Activity', input.activityId, 'activity.attachment_delete', 'Attachment deleted', { attachmentId: a.attachmentId, fileName: a.fileName, isInline: a.isInline }, this.world.origin(input.actorUserId, input.activityId));
		return { kind: 'ok', storageKey: a.storageKey };
	}
}
