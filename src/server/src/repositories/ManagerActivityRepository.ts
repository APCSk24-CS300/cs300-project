import { publishActivityWithScoring, type ActivityScoringPublication } from '../services/ActivityPolicyPublisher.ts';
import type { PublicationCheck, PublicationOutcome } from '../types/ManagerActivity.ts';
import { SESSION_ROOM_COLUMNS, SESSION_ROOM_JOINS, sessionRoom } from '../helper/sessionRoom.ts';
import type { SessionRoomRow } from '../helper/sessionRoom.ts';
import { randomUUID } from 'node:crypto';
import { TrainingPolicyTextRepository } from './TrainingPolicyTextRepository.ts';
import type { Pool, PoolClient } from 'pg';
import { canTransition, allowedTransitions } from '../helper/activityRules.ts';
import type {
	Activity, ActivityDraft, ActivityStatus, ActivitySummary, Announcement, AnnouncementInput, CreateOutcome, Displaced, FieldError, HistoryEntry, ListQuery,
	ManagerActivityStore, ManagerScope, NoticeInput, SemesterRef, Session, SessionInput, TransitionOutcome, UpdateInput, UpdateOutcome,
	ActivityTrainingSection, TrainingSectionInput
} from '../types/ManagerActivity.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import { completedTransition } from './ParticipationReviewRepository.ts';
import { originForActivity } from './ChangeOriginQuery.ts';
import { toHistoryEntry } from '../helper/activityHistory.ts';
import { textToDoc } from '../helper/richDocument.ts';
import { ATTACHMENT_SELECT, toView } from './ActivityAttachmentRepository.ts';
import type { RichDocument } from '../helper/richDocument.ts';

type Queryable = Pick<PoolClient, 'query'>;

/** Escapes LIKE wildcards so a search for "100%" is literal. */
const likePattern = (text: string): string => `%${text.replace(/[\\%_]/g, c => `\\${c}`)}%`;

interface ActivityRow {
	activity_id: string, organization_id: string, organization_name: string, title: string, description: string | null, description_doc: RichDocument | null, status: ActivityStatus,
	category_id: string | null, topic: 'a' | 'b' | 'neither', semester_id: string | null, second_semester_id: string | null, scoring_semester_id: string | null,
	registration_opens_at: Date | null, registration_closes_at: Date | null, cancellation_deadline: Date | null, waitlist_enabled: boolean,
	capacity: number | null, min_attended_sessions: number | null, version: number, created_at: Date, updated_at: Date,
	confirmed_count: string, can_manage: boolean,
	training_policy_key: string | null, training_section_key: string | null, section_classification: 'unclassified' | 'proposed' | 'confirmed',
	section_classification_reason: string | null, training_section_title: string | null
}
interface SessionRow extends SessionRoomRow {
	schedule_id: string, starts_at: Date, ends_at: Date, location: string | null, access_mode: 'online' | 'offline' | 'hybrid',
	access_link: string | null, capacity: number | null, is_mandatory: boolean | null
}

const ACTIVITY_SELECT = `
	SELECT a.activity_id, a.organization_id::text AS organization_id, o.name AS organization_name, a.title, a.description, a.description_doc, a.status,
	       a.category_id::text AS category_id, a.topic, a.semester_id::text AS semester_id, a.second_semester_id::text AS second_semester_id,
	       a.scoring_semester_id::text AS scoring_semester_id, a.registration_opens_at, a.registration_closes_at, a.cancellation_deadline,
	       a.waitlist_enabled, a.capacity, a.min_attended_sessions, a.version, a.created_at, a.updated_at,
	       a.training_policy_key, a.training_section_key, a.section_classification, a.section_classification_reason,
	       (SELECT t.title FROM "TrainingPolicySectionText" t
	        WHERE t.policy_key = a.training_policy_key AND t.section_key = a.training_section_key) AS training_section_title,
	       (SELECT COUNT(*) FROM "Registration" r WHERE r.activity_id = a.activity_id AND r.status = 'confirmed') AS confirmed_count,
	       EXISTS (SELECT 1 FROM "ActivityManage" m WHERE m.activity_id = a.activity_id AND m.user_id = $2) AS can_manage
	FROM "Activity" a JOIN "Organization" o ON o.organization_id = a.organization_id`;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
/** A JSON value for a `$n::jsonb` parameter: SQL NULL (not the JSON null) when there is no document. */
const jsonOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : JSON.stringify(v));
const idOf = (v: string | null | undefined): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const isNumericId = (v: unknown): v is string => typeof v === 'string' && /^[0-9]{1,9}$/.test(v);

function toSession(r: SessionRow): Session {
	return {
		sessionId: r.schedule_id, startsAt: r.starts_at.toISOString(), endsAt: r.ends_at.toISOString(), accessMode: r.access_mode,
		location: r.location, accessLink: r.access_link, capacity: r.capacity, roomId: r.room_id ?? null, room: sessionRoom(r, 'vi'),
		...(r.is_mandatory !== null && { mandatory: r.is_mandatory })
	};
}

/** The parts of an activity that count as "the schedule" for the notice and the deadline. */
const scheduleKey = (sessions: Session[]): string =>
	JSON.stringify(sessions.map(s => [Date.parse(s.startsAt), Date.parse(s.endsAt), s.location ?? '', s.accessMode, s.accessLink ?? '']));

function comparable(a: Activity): Record<string, unknown> {
	return {
		title: a.title, description: a.description, categoryId: a.categoryId, topic: a.topic, semesterId: a.semesterId, secondSemesterId: a.secondSemesterId,
		scoringSemesterId: a.scoringSemesterId, registrationOpensAt: a.registrationOpensAt, registrationClosesAt: a.registrationClosesAt,
		waitlistEnabled: a.waitlistEnabled, capacity: a.capacity, minAttendedSessions: a.minAttendedSessions,
		eligibility: { enrollmentYears: [...a.eligibility.enrollmentYears].sort(), facultyIds: [...a.eligibility.facultyIds].sort(), programIds: [...(a.eligibility.programIds ?? [])].sort() },
		sessions: a.sessions.map(s => ({ startsAt: s.startsAt, endsAt: s.endsAt, accessMode: s.accessMode, location: s.location, roomId: s.roomId ?? null,
			accessLink: s.accessLink, capacity: s.capacity, mandatory: s.mandatory })),
		trainingSection: a.trainingSection ? { policyKey: a.trainingSection.policyKey, sectionKey: a.trainingSection.sectionKey, classification: a.trainingSection.classification, reason: a.trainingSection.reason } : null
	};
}

/** The stored section columns as the API shape (spec 010); null when unclassified. */
function toTrainingSection(r: ActivityRow): ActivityTrainingSection | null {
	if (!r.training_policy_key || !r.training_section_key || r.section_classification === 'unclassified') return null;
	return { policyKey: r.training_policy_key, sectionKey: r.training_section_key, title: r.training_section_title,
		classification: r.section_classification, reason: r.section_classification_reason ?? '' };
}

/**
 * The four Activity.training_* values for a write (the table check needs them together). `undefined` keeps the stored values;
 * null clears them; the same section again keeps its classification (a confirmed section stays confirmed), a new one is `proposed`.
 */
function sectionColumns(next: TrainingSectionInput | null | undefined, before: ActivityTrainingSection | null | undefined): [string | null, string | null, string, string | null] {
	if (next === undefined) {
		return before ? [before.policyKey, before.sectionKey, before.classification, before.reason] : [null, null, 'unclassified', null];
	}
	if (next === null) return [null, null, 'unclassified', null];
	const same = before && before.policyKey === next.policyKey && before.sectionKey === next.sectionKey;
	return [next.policyKey, next.sectionKey, same ? before!.classification : 'proposed', next.reason.trim()];
}

/** Only the fields that differ, before and after (never a token or a personal value: an activity holds none). */
function diff(before: Activity, after: Activity): { changed: string[], before: Record<string, unknown>, after: Record<string, unknown> } {
	const b = comparable(before);
	const a = comparable(after);
	const changed = Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
	return { changed, before: Object.fromEntries(changed.map(k => [k, b[k]])), after: Object.fromEntries(changed.map(k => [k, a[k]])) };
}

/**
 * <code>ManagerActivityStore</code> over "Activity", "ActivitySchedule", "ActivityEligibility", "ActivityEligibleYear", "ActivityManage",
 * "ActivityAnnouncement", "Notification", "NotificationDelivery", "Registration" and "AuditLog" (schema.sql + activity_schema.sql).
 * Every write and its "AuditLog" row share one transaction. A capacity change locks the activity row (<code>SELECT ... FOR UPDATE</code>,
 * D-019) before it counts the confirmed registrations. Notifications are created by a separate call after the change is committed (D-008).
 */
export class ManagerActivityRepository implements ManagerActivityStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	// The scan is advisory. Recheck the locked row and schedule in the same transaction as both audits.
	async completeElapsed(afterId = '') {
		const { rows } = await this.pool.query<{ activity_id: string }>(`
			SELECT a.activity_id FROM "Activity" a
			JOIN "ActivitySchedule" s USING (activity_id)
			WHERE a.status IN ('published','ongoing') AND a.activity_id > $1
			GROUP BY a.activity_id HAVING max(s.ends_at) <= statement_timestamp()
				AND bool_and(isfinite(s.starts_at) AND isfinite(s.ends_at) AND s.starts_at < s.ends_at)
			ORDER BY a.activity_id LIMIT 50`, [afterId]);
		for (const { activity_id: id } of rows) {
			try {
				await withTransaction(this.pool, async client => {
					const { rows: [head] } = await client.query(
						'SELECT status FROM "Activity" WHERE activity_id=$1 FOR UPDATE SKIP LOCKED', [id]);
					if (!head || !['published','ongoing'].includes(head.status)) return;
					if (head.status === 'published') {
						const started = await this.transitionIn(client,id,'ongoing',null,null);
						if (started.kind !== 'ok') throw new Error('Activity start failed');
					}
					const completed = await this.transitionIn(client,id,'completed',null,null);
					if (completed.kind !== 'ok') throw new Error('Activity completion failed');
				});
			} catch (error) {
				console.error('[ACTIVITY] Automatic completion failed', id, error instanceof Error ? error.name : 'unknown');
			}
		}
		return rows.length === 50 ? rows[rows.length - 1]!.activity_id : '';
	}

	private async elapsed(client: PoolClient, id: string): Promise<boolean> {
		const { rows: [schedule] } = await client.query(`
			SELECT NOT EXISTS (SELECT FROM "AuditLog" WHERE entity_id=$1 AND ${completedTransition})
				AND bool_and(isfinite(starts_at) AND isfinite(ends_at) AND starts_at < ends_at
				AND ends_at <= clock_timestamp()) AS elapsed
			FROM (SELECT starts_at,ends_at FROM "ActivitySchedule" WHERE activity_id=$1 FOR UPDATE) sessions`, [id]);
		return schedule.elapsed === true;
	}

	async semesters(db: Queryable = this.pool): Promise<SemesterRef[]> {
		const { rows } = await db.query<{ id: string, starts_at: string }>(`SELECT semester_id::text AS id, to_char(starts_at, 'YYYY-MM-DD') AS starts_at FROM "Semester" ORDER BY starts_at`);
		return rows.map(r => ({ id: r.id, startsAt: r.starts_at }));
	}

	async unknownReferences(draft: ActivityDraft): Promise<FieldError[]> {
		const out: FieldError[] = [];
		const bad = (field: string, message: string) => out.push({ field, code: 'INVALID_VALUE', message });
		if (draft.categoryId) {
			const ok = isNumericId(draft.categoryId) && (await this.pool.query('SELECT 1 FROM "ActivityCategory" WHERE category_id = $1', [Number(draft.categoryId)])).rowCount === 1;
			if (!ok) bad('categoryId', 'This category does not exist');
		}
		for (const field of ['semesterId', 'secondSemesterId', 'scoringSemesterId'] as const) {
			const v = draft[field];
			if (!v) continue;
			const ok = isNumericId(v) && (await this.pool.query('SELECT 1 FROM "Semester" WHERE semester_id = $1', [Number(v)])).rowCount === 1;
			if (!ok) bad(field, 'This semester does not exist');
		}
		const section = draft.trainingSection;
		if (section && typeof section === 'object' && typeof section.policyKey === 'string' && typeof section.sectionKey === 'string') {
			const ok = (await this.pool.query('SELECT 1 FROM "TrainingPolicySection" WHERE policy_key = $1 AND section_key = $2',
				[section.policyKey, section.sectionKey])).rowCount === 1;
			if (!ok) bad('trainingSection.sectionKey', 'This training policy section does not exist');
		}
		const programs = draft.eligibility?.programIds ?? [];
		if (programs.length > 0) {
			const { rows } = await this.pool.query<{ id: string }>('SELECT program_id::text AS id FROM "Program" WHERE is_active AND program_id = ANY($1::int[])',
				[programs.filter(p => /^[1-9][0-9]{0,8}$/.test(p)).map(Number)]);
			const known = new Set(rows.map(r => r.id));
			programs.forEach((p, i) => { if (!known.has(p)) bad(`eligibility.programIds[${i}]`, 'This program does not exist or is inactive'); });
		}
		const rooms = (draft.sessions ?? []).map((s, i) => ({ i, id: s.roomId, sessionId: (s as { sessionId?: string }).sessionId })).filter(r => typeof r.id === 'string' && /^[1-9][0-9]{0,8}$/.test(r.id));
		for (const r of rooms) {
			// An active room, or the inactive room the session already uses (inactive rooms stay on old records).
			const ok = (await this.pool.query(`SELECT 1 FROM "Room" WHERE room_id = $1 AND (is_active OR EXISTS (
				SELECT 1 FROM "ActivitySchedule" s WHERE s.room_id = $1 AND s.schedule_id::text = $2))`, [Number(r.id), r.sessionId ?? ''])).rowCount === 1;
			if (!ok) bad(`sessions[${r.i}].roomId`, 'This room does not exist or is inactive');
		}
		const faculties = draft.eligibility?.facultyIds ?? [];
		if (faculties.length > 0) {
			const { rows } = await this.pool.query<{ faculty_id: string }>('SELECT faculty_id FROM "Faculty" WHERE faculty_id = ANY($1::text[])', [faculties]);
			const known = new Set(rows.map(r => r.faculty_id));
			faculties.forEach((f, i) => { if (!known.has(f)) bad(`eligibility.facultyIds[${i}]`, 'This faculty does not exist'); });
		}
		return out;
	}

	/**
	 * Scope from the organization tree (D-055), read on every call. A CLUB membership covers its organization; FACULTY covers it and every
	 * organization below it; OFFICE covers every organization. A membership without a scope level, or an ended one, grants nothing. The
	 * recursion joins on the pair (organization, root), so a cycle in the parent links stops instead of looping.
	 */
	async scopeFor(userId: string): Promise<ManagerScope> {
		return ManagerActivityRepository.readScope(this.pool, userId);
	}

	static async readScope(db: Queryable, userId: string): Promise<ManagerScope> {
		const { rows: members } = await db.query<{ organization_id: string, scope_level: string }>(
			`SELECT organization_id::text AS organization_id, scope_level FROM "OrganizationMember"
			 WHERE user_id = $1 AND scope_level IS NOT NULL AND starts_at <= CURRENT_TIMESTAMP AND (ends_at IS NULL OR ends_at > CURRENT_TIMESTAMP)`, [userId]);
		if (members.length === 0) return { organizationIds: [], office: false };
		if (members.some(m => m.scope_level === 'office')) {
			const all = await db.query<{ id: string }>('SELECT organization_id::text AS id FROM "Organization" ORDER BY organization_id');
			return { organizationIds: all.rows.map(r => r.id), office: true };
		}
		const roots = members.map(m => Number(m.organization_id));
		const wide = members.filter(m => m.scope_level === 'faculty').map(m => Number(m.organization_id));
		const { rows } = await db.query<{ id: string }>(
			`WITH RECURSIVE tree(organization_id, root) AS (
				SELECT o.organization_id, o.organization_id FROM "Organization" o WHERE o.organization_id = ANY($1::bigint[])
				UNION
				SELECT c.organization_id, t.root FROM "Organization" c JOIN tree t ON c.parent_organization_id = t.organization_id
				WHERE t.root = ANY($2::bigint[])
			 ) SELECT DISTINCT organization_id::text AS id FROM tree ORDER BY id`, [roots, wide]);
		return { organizationIds: rows.map(r => r.id), office: false };
	}

	/** The ids of the non-deleted inline images of an activity: what an `image` node of its documents may use (D-048). */
	async inlineImageIds(activityId: string): Promise<Set<string>> {
		const { rows } = await this.pool.query<{ id: string }>('SELECT attachment_id::text AS id FROM "ActivityAttachment" WHERE activity_id = $1 AND is_inline AND deleted_at IS NULL', [activityId]);
		return new Set(rows.map(r => r.id));
	}

	async descendantsIn(organizationId: string, allowed: string[]): Promise<string[]> {
		if (!isNumericId(organizationId)) return [];
		const { rows } = await this.pool.query<{ id: string }>(
			`WITH RECURSIVE t(id) AS (
				SELECT organization_id FROM "Organization" WHERE organization_id = $1::bigint
				UNION SELECT c.organization_id FROM "Organization" c JOIN t ON c.parent_organization_id = t.id
			 ) SELECT id::text AS id FROM t WHERE id = ANY($2::bigint[]) ORDER BY id`, [Number(organizationId), allowed.filter(isNumericId).map(Number)]);
		return rows.map(r => r.id);
	}

	async memberOrganizationIds(userId: string): Promise<string[]> {
		return (await this.scopeFor(userId)).organizationIds;
	}

	async isLinked(userId: string, activityId: string): Promise<boolean> {
		const { rowCount } = await this.pool.query('SELECT 1 FROM "ActivityManage" WHERE user_id = $1 AND activity_id = $2', [userId, activityId]);
		return rowCount === 1;
	}

	async list(viewerId: string, organizationIds: string[], query: ListQuery): Promise<{ items: ActivitySummary[], total: number }> {
		if (organizationIds.length === 0) return { items: [], total: 0 };
		const params: unknown[] = [organizationIds.filter(isNumericId).map(Number)];
		const where = ['a.organization_id = ANY($1::bigint[])'];
		const bind = (v: unknown) => { params.push(v); return `$${params.length}`; };
		if (query.status) where.push(`a.status = ${bind(query.status)}`);
		if (query.organizationId && isNumericId(query.organizationId)) where.push(`a.organization_id = ${bind(Number(query.organizationId))}`);
		if (query.q) where.push(`a.title ILIKE ${bind(likePattern(query.q))} ESCAPE '\\'`);
		// The viewer is bound only when a clause needs it, so the count query never gets an unused parameter.
		if (query.linkedOnly) where.push(`EXISTS (SELECT 1 FROM "ActivityManage" l WHERE l.activity_id = a.activity_id AND l.user_id = ${bind(viewerId)})`);
		if (query.createdByViewer) where.push(`a.created_by_user_id = ${bind(viewerId)}`);
		const clause = where.join(' AND ');
		const total = await this.pool.query<{ n: string }>(`SELECT COUNT(*) AS n FROM "Activity" a WHERE ${clause}`, params);
		const viewer = bind(viewerId);
		const limit = bind(query.limit);
		const offset = bind((query.page - 1) * query.limit);
		const { rows } = await this.pool.query<{
			activity_id: string, title: string, status: ActivityStatus, organization_id: string, organization_name: string, starts_at: Date | null,
			registration_opens_at: Date | null, registration_closes_at: Date | null, capacity: number | null, confirmed_count: string, can_manage: boolean, version: number
		}>(
			`SELECT a.activity_id, a.title, a.status, a.organization_id::text AS organization_id, o.name AS organization_name,
			        (SELECT MIN(s.starts_at) FROM "ActivitySchedule" s WHERE s.activity_id = a.activity_id) AS starts_at,
			        a.registration_opens_at, a.registration_closes_at, a.capacity,
			        (SELECT COUNT(*) FROM "Registration" r WHERE r.activity_id = a.activity_id AND r.status = 'confirmed') AS confirmed_count,
			        EXISTS (SELECT 1 FROM "ActivityManage" m WHERE m.activity_id = a.activity_id AND m.user_id = ${viewer}) AS can_manage, a.version
			 FROM "Activity" a JOIN "Organization" o ON o.organization_id = a.organization_id
			 WHERE ${clause} ORDER BY a.created_at DESC, a.activity_id LIMIT ${limit} OFFSET ${offset}`, params);
		return {
			total: Number(total.rows[0]?.n ?? 0),
			items: rows.map(r => ({
				activityId: r.activity_id, title: r.title, status: r.status, organizationId: r.organization_id, organizationName: r.organization_name, startsAt: iso(r.starts_at),
				registrationOpensAt: iso(r.registration_opens_at), registrationClosesAt: iso(r.registration_closes_at), capacity: r.capacity,
				confirmedCount: Number(r.confirmed_count), canManage: r.can_manage, version: r.version
			}))
		};
	}

	private async load(db: Queryable, activityId: string, viewerId: string | null, lock = false): Promise<Activity | null> {
		const head = await db.query<ActivityRow>(`${ACTIVITY_SELECT} WHERE a.activity_id = $1${lock ? ' FOR UPDATE OF a' : ''}`, [activityId, viewerId]);
		const r = head.rows[0];
		if (!r) return null;
		const [sessions, years, faculties, attachments, programs] = await Promise.all([
			db.query<SessionRow>(
				`SELECT s.schedule_id::text AS schedule_id, s.starts_at, s.ends_at, s.location, s.access_mode, s.access_link, s.capacity, s.is_mandatory, ${SESSION_ROOM_COLUMNS}
				 FROM "ActivitySchedule" s ${SESSION_ROOM_JOINS} WHERE s.activity_id = $1 ORDER BY s.starts_at, s.schedule_id`, [activityId]),
			db.query<{ y: number }>('SELECT enrollment_year AS y FROM "ActivityEligibleYear" WHERE activity_id = $1 ORDER BY enrollment_year', [activityId]),
			db.query<{ f: string }>('SELECT faculty_id AS f FROM "ActivityEligibility" WHERE activity_id = $1 ORDER BY faculty_id', [activityId]),
			db.query(`${ATTACHMENT_SELECT} WHERE t.activity_id = $1 AND t.deleted_at IS NULL ORDER BY t.created_at, t.attachment_id`, [activityId]),
			db.query<{ p: string }>('SELECT program_id::text AS p FROM "ActivityEligibleProgram" WHERE activity_id = $1 ORDER BY program_id', [activityId])
		]);
		const views = attachments.rows.map(a => ({ inline: a.is_inline as boolean, view: toView(a) }));
		return {
			activityId: r.activity_id, title: r.title, description: r.description, descriptionDoc: r.description_doc ?? (r.description ? textToDoc(r.description) : null),
			files: views.filter(v => !v.inline).map(v => v.view), inlineImages: views.filter(v => v.inline).map(v => v.view), status: r.status, organizationId: r.organization_id, categoryId: r.category_id,
			topic: r.topic, semesterId: r.semester_id, secondSemesterId: r.second_semester_id, scoringSemesterId: r.scoring_semester_id,
			eligibility: { enrollmentYears: years.rows.map(x => x.y), facultyIds: faculties.rows.map(x => x.f), programIds: programs.rows.map(x => x.p) },
			registrationOpensAt: iso(r.registration_opens_at), registrationClosesAt: iso(r.registration_closes_at), cancellationDeadline: iso(r.cancellation_deadline),
			waitlistEnabled: r.waitlist_enabled, capacity: r.capacity, minAttendedSessions: r.min_attended_sessions, sessions: sessions.rows.map(toSession),
			confirmedCount: Number(r.confirmed_count), canManage: r.can_manage, allowedTransitions: allowedTransitions(r.status), version: r.version,
			createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(), trainingSection: toTrainingSection(r)
		};
	}

	async find(activityId: string, viewerId: string): Promise<Activity | null> {
		const activity = await this.load(this.pool, activityId, viewerId);
		if (activity?.trainingSection) {
			const section = activity.trainingSection;
			const text = await new TrainingPolicyTextRepository(this.pool).load(section.policyKey);
			section.display = text.display('section',section.sectionKey);
		}
		return activity;
	}

	private async writeSessions(client: Queryable, activityId: string, incoming: SessionInput[] & { sessionId?: string }[]): Promise<'ok' | 'in_use'> {
		const existing = await client.query<{ id: string }>('SELECT schedule_id::text AS id FROM "ActivitySchedule" WHERE activity_id = $1', [activityId]);
		const have = new Set(existing.rows.map(r => r.id));
		const keep = new Set<string>();
		for (const raw of incoming as (SessionInput & { sessionId?: string })[]) {
			// specs/011: a session in a room stores the room and its composed label; otherwise the free text and no room.
			const roomId = raw.roomId ? Number(raw.roomId) : null;
			const label = roomId === null ? null : (await client.query<{ label: string }>(
				`SELECT concat_ws(' · ', r.name_vi, b.name_vi, c.name_vi) AS label FROM "Room" r JOIN "Building" b ON b.building_id = r.building_id
				 JOIN "Campus" c ON c.campus_id = b.campus_id WHERE r.room_id = $1`, [roomId])).rows[0]?.label ?? null;
			const s = { ...raw, location: label ?? raw.location };
			if (s.sessionId && have.has(s.sessionId)) {
				keep.add(s.sessionId);
				await client.query(
					`UPDATE "ActivitySchedule" SET starts_at = $3, ends_at = $4, location = $5, access_mode = $6, access_link = $7, capacity = $8,
					  is_mandatory = COALESCE($9, is_mandatory), room_id = $10
					 WHERE activity_id = $1 AND schedule_id = $2`,
					[activityId, Number(s.sessionId), s.startsAt, s.endsAt, s.location?.trim() || null, s.accessMode, s.accessLink?.trim() || null, s.capacity ?? null, s.mandatory ?? null, label === null ? null : roomId]);
			} else {
				await client.query(
					`INSERT INTO "ActivitySchedule" (activity_id, starts_at, ends_at, location, access_mode, access_link, capacity, is_mandatory, room_id)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
					[activityId, s.startsAt, s.endsAt, s.location?.trim() || null, s.accessMode, s.accessLink?.trim() || null, s.capacity ?? null, s.mandatory ?? false, label === null ? null : roomId]);
			}
		}
		for (const id of have) {
			if (keep.has(id)) continue;
			const attended = await client.query('SELECT 1 FROM "Attendance" WHERE schedule_id = $1 LIMIT 1', [Number(id)]);
			if ((attended.rowCount ?? 0) > 0) return 'in_use';
			await client.query('DELETE FROM "ActivitySchedule" WHERE schedule_id = $1', [Number(id)]);
		}
		return 'ok';
	}

	private async writeEligibility(client: Queryable, activityId: string, years: number[], faculties: string[], programs?: string[]): Promise<void> {
		if (programs !== undefined) {
			await client.query('DELETE FROM "ActivityEligibleProgram" WHERE activity_id = $1', [activityId]);
			for (const p of new Set(programs)) await client.query('INSERT INTO "ActivityEligibleProgram" (activity_id, program_id) VALUES ($1, $2)', [activityId, Number(p)]);
		}
		await client.query('DELETE FROM "ActivityEligibleYear" WHERE activity_id = $1', [activityId]);
		await client.query('DELETE FROM "ActivityEligibility" WHERE activity_id = $1', [activityId]);
		for (const y of new Set(years)) await client.query('INSERT INTO "ActivityEligibleYear" (activity_id, enrollment_year) VALUES ($1, $2)', [activityId, y]);
		for (const f of new Set(faculties)) await client.query('INSERT INTO "ActivityEligibility" (activity_id, faculty_id) VALUES ($1, $2)', [activityId, f]);
	}

	private async promoteAfterCapacityIncrease(client: Queryable, activity: Activity): Promise<{ userId: string, registrationId: string }[]> {
		if (!activity.waitlistEnabled || activity.sessions.length !== 1) return [];
		const session = activity.sessions[0]!;
		const { rows } = await client.query<{ registration_id: string, user_id: string }>(
			`SELECT r.registration_id::text, r.user_id
			 FROM "Registration" r
			 JOIN "Student" st ON st.user_id = r.user_id
			 WHERE r.activity_id = $1 AND r.status = 'waitlisted'
			   AND (NOT EXISTS (SELECT 1 FROM "ActivityEligibility" e WHERE e.activity_id = r.activity_id)
			        OR EXISTS (SELECT 1 FROM "ActivityEligibility" e WHERE e.activity_id = r.activity_id AND e.faculty_id = st.faculty_id))
			   AND (NOT EXISTS (SELECT 1 FROM "ActivityEligibleYear" y WHERE y.activity_id = r.activity_id)
			        OR EXISTS (SELECT 1 FROM "ActivityEligibleYear" y WHERE y.activity_id = r.activity_id AND y.enrollment_year = st.enrollment_year))
			 ORDER BY r.queue_sequence, r.registration_id`, [activity.activityId]);
		const promoted: { userId: string, registrationId: string }[] = [];
		for (const row of rows) {
			const activityCount = Number((await client.query<{ n: string }>(
				`SELECT COUNT(*) AS n FROM "Registration" WHERE activity_id = $1 AND status = 'confirmed'`, [activity.activityId])).rows[0]!.n);
			if (activity.capacity !== null && activityCount >= activity.capacity) break;
			if (session.capacity !== null) {
				const sessionCount = Number((await client.query<{ n: string }>(
					`SELECT COUNT(*) AS n FROM "RegistrationSession" rs JOIN "Registration" r ON r.registration_id = rs.registration_id
					 WHERE rs.schedule_id = $1 AND r.status = 'confirmed'`, [Number(session.sessionId)])).rows[0]!.n);
				if (sessionCount >= session.capacity) break;
			}
			await client.query(
				`UPDATE "Registration" SET status = 'confirmed', confirmed_at = CURRENT_TIMESTAMP, queue_sequence = NULL
				 WHERE registration_id = $1::bigint AND status = 'waitlisted'`, [Number(row.registration_id)]);
			promoted.push({ userId: row.user_id, registrationId: row.registration_id });
		}
		return promoted;
	}

	async create(actorUserId: string, draft: ActivityDraft, deadline: string | null): Promise<Activity> {
		return withTransaction(this.pool, client => this.createIn(client, actorUserId, draft, deadline));
	}

	/**
	 * Creates one draft inside the caller's transaction: the activity, its sessions and eligibility, the creator's ActivityManage link and the
	 * audit entry. The activity import calls it once per row inside its own transaction, so the whole file is all or nothing (D-015).
	 */
	async createIn(client: Queryable, actorUserId: string, draft: ActivityDraft, deadline: string | null, audit: { action: string, reason: string } = { action: 'activity.create', reason: 'Draft created' }): Promise<Activity> {
		const id = `ACT-${randomUUID().slice(0, 8).toUpperCase()}`;
		await client.query(
			`INSERT INTO "Activity" (activity_id, organization_id, title, description, category_id, semester_id, second_semester_id, scoring_semester_id, topic, capacity,
			                         registration_opens_at, registration_closes_at, status, waitlist_enabled, min_attended_sessions, cancellation_deadline, created_by_user_id, description_doc,
			                         training_policy_key, training_section_key, section_classification, section_classification_reason)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'draft', $13, $14, $15, $16, $17::jsonb, $18, $19, $20, $21)`,
			[id, Number(draft.organizationId), draft.title?.trim(), draft.description?.trim() || null, idOf(draft.categoryId), idOf(draft.semesterId), idOf(draft.secondSemesterId),
				idOf(draft.scoringSemesterId), draft.topic ?? 'neither', draft.capacity ?? null, draft.registrationOpensAt ?? null, draft.registrationClosesAt ?? null,
				draft.waitlistEnabled === true, draft.minAttendedSessions ?? null, deadline, actorUserId,
				// the import and plain-text callers send no document: one paragraph per line (D-046)
				jsonOrNull(draft.descriptionDoc !== undefined ? draft.descriptionDoc : draft.description?.trim() ? textToDoc(draft.description.trim()) : null),
				...sectionColumns(draft.trainingSection ?? null, null)]);
		await this.writeSessions(client, id, draft.sessions ?? []);
		await this.writeEligibility(client, id, draft.eligibility?.enrollmentYears ?? [], draft.eligibility?.facultyIds ?? [], draft.eligibility?.programIds ?? []);
		await client.query('INSERT INTO "ActivityManage" (activity_id, user_id) VALUES ($1, $2)', [id, actorUserId]);
		const created = (await this.load(client, id, actorUserId))!;
		const origin = await originForActivity(client, actorUserId, id);
		await writeAudit(client, { actorUserId, entityType: 'Activity', entityId: id, action: audit.action, reason: audit.reason, after: { ...comparable(created), ...origin } });
		return created;
	}

	async update(input: UpdateInput): Promise<UpdateOutcome> {
		const { activityId, actorUserId, next } = input;
		return withTransaction(this.pool, async (client): Promise<UpdateOutcome> => {
			// The lock comes first: the confirmed count below is then the count that is applied (D-019).
			const before = await this.load(client, activityId, actorUserId, true);
			if (!before) return { kind: 'not_found' };
			if (input.expectedVersion !== null && input.expectedVersion !== before.version) return { kind: 'precondition_failed', current: before };
			if (before.status === 'completed' || before.status === 'cancelled') return { kind: 'closed', status: before.status };
			if (next.scoringSemesterId !== undefined && next.scoringSemesterId !== before.scoringSemesterId) {
				const { rows: [storage] } = await client.query<{ available: boolean }>(
					`SELECT has_table_privilege(to_regclass('"ActivityTrainingPolicy"'),'SELECT') AS available`);
				if (storage.available && (await client.query('SELECT FROM "ActivityTrainingPolicy" WHERE activity_id=$1', [activityId])).rowCount) {
					return { kind: 'scoring_semester_bound' };
				}
			}

			const confirmed = Number((await client.query<{ n: string }>('SELECT COUNT(*) AS n FROM "Registration" WHERE activity_id = $1 AND status = \'confirmed\'', [activityId])).rows[0]!.n);
			const capacity = next.capacity === undefined ? before.capacity : next.capacity;
			const excess = capacity !== null && confirmed > capacity ? confirmed - capacity : 0;
			if (excess > 0 && !input.confirmCapacityReduction) return { kind: 'capacity_confirmation_required', confirmedCount: confirmed, excessCount: excess };

			const eligibilityChanged = next.eligibility !== undefined && (
				JSON.stringify([...new Set(next.eligibility.enrollmentYears)].sort()) !== JSON.stringify([...new Set(before.eligibility.enrollmentYears)].sort()) ||
				JSON.stringify([...new Set(next.eligibility.facultyIds)].sort()) !== JSON.stringify([...new Set(before.eligibility.facultyIds)].sort())
			);
			if (eligibilityChanged) {
				const active = await client.query<{ n: string }>(
					`SELECT COUNT(*) AS n FROM "Registration" WHERE activity_id = $1 AND status IN ('confirmed', 'waitlisted', 'pending_approval')`, [activityId]);
				const activeRegistrationCount = Number(active.rows[0]!.n);
				if (activeRegistrationCount > 0) return { kind: 'eligibility_change_blocked', activeRegistrationCount };
			}

			const waitlist = next.waitlistEnabled === undefined ? before.waitlistEnabled : next.waitlistEnabled;
			await client.query(
				`UPDATE "Activity" SET title = $2, description = $3, category_id = $4, semester_id = $5, second_semester_id = $6, scoring_semester_id = $7, topic = $8,
				        capacity = $9, registration_opens_at = $10, registration_closes_at = $11, waitlist_enabled = $12, min_attended_sessions = $13,
				        cancellation_deadline = $14, description_doc = $15::jsonb, training_policy_key = $16, training_section_key = $17,
				        section_classification = $18, section_classification_reason = $19, version = version + 1, updated_at = CURRENT_TIMESTAMP
				 WHERE activity_id = $1`,
				[activityId, (next.title ?? before.title).trim(), next.description === undefined ? before.description : next.description?.trim() || null,
					idOf(next.categoryId === undefined ? before.categoryId : next.categoryId), idOf(next.semesterId === undefined ? before.semesterId : next.semesterId),
					idOf(next.secondSemesterId === undefined ? before.secondSemesterId : next.secondSemesterId),
					idOf(next.scoringSemesterId === undefined ? before.scoringSemesterId : next.scoringSemesterId), next.topic ?? before.topic, capacity,
					next.registrationOpensAt === undefined ? before.registrationOpensAt : next.registrationOpensAt,
					next.registrationClosesAt === undefined ? before.registrationClosesAt : next.registrationClosesAt, waitlist,
					next.minAttendedSessions === undefined ? before.minAttendedSessions : next.minAttendedSessions, input.deadline,
					jsonOrNull(next.descriptionDoc !== undefined ? next.descriptionDoc : next.description !== undefined ? (next.description?.trim() ? textToDoc(next.description.trim()) : null) : before.descriptionDoc),
					...sectionColumns(next.trainingSection, before.trainingSection)]);
			if (next.sessions !== undefined) {
				const result = await this.writeSessions(client, activityId, next.sessions);
				if (result === 'in_use') throw new SessionInUse();
			}
			if (next.eligibility !== undefined) await this.writeEligibility(client, activityId, next.eligibility.enrollmentYears, next.eligibility.facultyIds, next.eligibility.programIds);

			const displaced: Displaced[] = [];
			if (excess > 0) {
				await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['registration_queue_sequence']);
				const { rows } = await client.query<{ registration_id: string, user_id: string }>(
					`SELECT registration_id::text AS registration_id, user_id FROM "Registration"
					 WHERE activity_id = $1 AND status = 'confirmed' ORDER BY registered_at DESC, registration_id DESC LIMIT $2`, [activityId, excess]);
				const ordered = [...rows].reverse(); // earliest-registered displaced person first
				if (waitlist) {
					const base = Number((await client.query<{ m: string | null }>('SELECT MIN(queue_sequence)::text AS m FROM "Registration"')).rows[0]!.m ?? '1');
					for (let i = 0; i < ordered.length; i++) {
						await client.query(
							`UPDATE "Registration" SET status = 'waitlisted', waitlisted_at = CURRENT_TIMESTAMP, queue_sequence = $2, confirmed_at = NULL WHERE registration_id = $1`,
							[Number(ordered[i]!.registration_id), base - (ordered.length - i)]);
						displaced.push({ userId: ordered[i]!.user_id, registrationId: ordered[i]!.registration_id, to: 'waitlisted' });
					}
				} else {
					for (const r of ordered) {
						await client.query(`UPDATE "Registration" SET status = 'cancelled' WHERE registration_id = $1`, [Number(r.registration_id)]);
						displaced.push({ userId: r.user_id, registrationId: r.registration_id, to: 'cancelled' });
					}
				}
			}

			const beforePromotion = (await this.load(client, activityId, actorUserId))!;
			const activityCapacityIncreased = before.capacity !== null && beforePromotion.capacity === null ||
				before.capacity !== null && beforePromotion.capacity !== null && beforePromotion.capacity > before.capacity;
			const sessionCapacityIncreased = before.sessions.some(previous => {
				const current = beforePromotion.sessions.find(session => session.sessionId === previous.sessionId);
				return current && (previous.capacity !== null && current.capacity === null || previous.capacity !== null && current.capacity !== null && current.capacity > previous.capacity);
			});
			const promoted = activityCapacityIncreased || sessionCapacityIncreased
				? await this.promoteAfterCapacityIncrease(client, beforePromotion)
				: [];
			const after = (await this.load(client, activityId, actorUserId))!;
			const d = diff(before, after);
			const origin = await originForActivity(client, actorUserId, activityId);
			await writeAudit(client, { actorUserId, entityType: 'Activity', entityId: activityId, action: 'activity.update', reason: 'Activity edited', before: d.before, after: { ...d.after, ...origin } });
			if (displaced.length > 0) {
				await writeAudit(client, {
					actorUserId, entityType: 'Activity', entityId: activityId, action: 'activity.capacity_reduction_confirmed', reason: 'Capacity reduced below the confirmed count',
					before: { capacity: before.capacity, confirmed }, after: { capacity, displaced: displaced.map(x => ({ registrationId: x.registrationId, to: x.to })), ...origin }
				});
			}
			return { kind: 'ok', activity: after, displaced, promoted, changed: d.changed, scheduleChanged: scheduleKey(before.sessions) !== scheduleKey(after.sessions) };
		}).catch(err => {
			if (err instanceof SessionInUse) return { kind: 'session_in_use' } as UpdateOutcome;
			throw err;
		});
	}

	async publish(input: ActivityScoringPublication, check: PublicationCheck): Promise<PublicationOutcome> {
		const { activityId, actor, expectedActivityVersion } = input;
		return withTransaction(this.pool, async (client): Promise<PublicationOutcome> => {
			const current = await this.load(client, activityId, actor, true);
			if (!current) return { kind: 'not_found' };
			const scope = await ManagerActivityRepository.readScope(client, actor);
			if (!scope.organizationIds.includes(current.organizationId)) return { kind: 'not_found' };
			if (!current.canManage) return { kind: 'forbidden' };
			if (current.status === 'draft') {
				if (current.version !== expectedActivityVersion) return { kind: 'precondition_failed', current };
				const errors = check(current, await this.semesters(client));
				if (errors.length) return { kind: 'not_publishable', errors };
			}
			// Exact retries skip the callback. Read the current representation under the same lock.
			await publishActivityWithScoring(client, input, async db => {
				const result = await this.transitionIn(db, activityId, 'published', expectedActivityVersion, actor);
				if (result.kind !== 'ok') throw new Error('Locked Activity transition failed');
			});
			return { kind: 'ok', activity: (await this.load(client, activityId, actor))!, previous: 'draft' };
		});
	}

	async transition(activityId: string, to: ActivityStatus, expectedVersion: number | null, actorUserId: string): Promise<TransitionOutcome> {
		if (to === 'published') {
			const current = await this.find(activityId, actorUserId);
			return current ? { kind: 'invalid_transition', status: current.status } : { kind: 'not_found' };
		}
		return withTransaction(this.pool, client => this.transitionIn(client, activityId, to, expectedVersion, actorUserId));
	}

	private async transitionIn(client: PoolClient, activityId: string, to: ActivityStatus, expectedVersion: number | null, actorUserId: string | null): Promise<TransitionOutcome> {
		const before = await this.load(client, activityId, actorUserId, true);
		if (!before) return { kind: 'not_found' };
		if (expectedVersion !== null && expectedVersion !== before.version) return { kind: 'precondition_failed', current: before };
		// An automatic start is part of the same catch-up transaction as completion.
		const needsElapsedSchedule = to === 'completed' || (to === 'ongoing' && actorUserId === null);
		if (!canTransition(before.status, to) || (needsElapsedSchedule && !await this.elapsed(client, activityId))) return { kind: 'invalid_transition', status: before.status };
		const transition = await client.query<{ transitioned_at: string }>(
			`UPDATE "Activity" SET status = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE activity_id = $1
			 RETURNING to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS transitioned_at`,
			[activityId, to]);
		const after = (await this.load(client, activityId, actorUserId))!;
		const origin = actorUserId === null ? { producer: 'activity_clock' } : await originForActivity(client, actorUserId, activityId);
		await writeAudit(client, {
			actorUserId, entityType: 'Activity', entityId: activityId, action: to === 'published' ? 'activity.publish' : 'activity.transition',
			reason: `Status ${before.status} to ${to}`, before: { status: before.status }, after: { status: to, ...origin,
				...(to === 'completed' ? { completedAt: transition.rows[0].transitioned_at } : {}) }
		});
		return { kind: 'ok', activity: after, previous: before.status };
	}

	async recipients(activityId: string): Promise<string[]> {
		const { rows } = await this.pool.query<{ user_id: string }>(
			`SELECT user_id FROM "Registration" WHERE activity_id = $1 AND status IN ('confirmed', 'waitlisted')
			 UNION SELECT user_id FROM "ActivityFollow" WHERE activity_id = $1 ORDER BY user_id`, [activityId]);
		return rows.map(r => r.user_id);
	}

	async queueNotices(input: NoticeInput): Promise<number> {
		const people = input.userIds ?? await this.recipients(input.activityId);
		if (people.length === 0) return 0;
		await withTransaction(this.pool, async client => {
			const created = await client.query<{ notification_id: string }>(
				`INSERT INTO "Notification"
				 (recipient_user_id, activity_id, announcement_id, event_key, target_type, target_id, type, message)
				 SELECT u, $2, $3,
				        $4 || ':' || $2 || COALESCE(':' || ($3::bigint)::text, '') || ':' || u,
				        CASE WHEN $4='activity_announcement' THEN 'announcement' ELSE 'activity' END,
				        $2, $4, $5
				 FROM unnest($1::text[]) AS u
				 ON CONFLICT (recipient_user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
				 RETURNING notification_id::text AS notification_id`,
				[people, input.activityId, input.announcementId ? Number(input.announcementId) : null, input.type, input.message]);
			if (created.rows.length > 0) {
				await client.query(
					`INSERT INTO "NotificationDelivery" (notification_id, channel) SELECT n, 'email' FROM unnest($1::bigint[]) AS n ON CONFLICT DO NOTHING`,
					[created.rows.map(r => Number(r.notification_id))]);
			}
		});
		return people.length;
	}

	async recordDenied(actorUserId: string, entityType: string, entityId: string, action: string): Promise<void> {
		try {
			await writeAudit(this.pool, { actorUserId, entityType, entityId, action: 'access_denied', reason: `Refused: ${action}` });
		} catch (err) {
			console.error(`[MANAGER] ${new Date().toISOString()} user=${actorUserId} kind=audit_denied_failed`, err);
		}
	}

	async history(activityId: string, page: number, limit: number): Promise<{ items: HistoryEntry[], total: number }> {
		const where = `l.action <> 'access_denied' AND ((l.entity_type = 'Activity' AND l.entity_id = $1)
			OR (l.entity_type = 'ActivityAnnouncement' AND l.after_values ->> 'activityId' = $1))`;
		const total = await this.pool.query<{ n: string }>(`SELECT COUNT(*) AS n FROM "AuditLog" l WHERE ${where}`, [activityId]);
		const { rows } = await this.pool.query<{ id: string, occurred_at: Date, action: string, reason: string, actor_name: string | null, before_values: Record<string, unknown> | null, after_values: Record<string, unknown> | null }>(
			`SELECT l.audit_id::text AS id, l.occurred_at, l.action, l.reason, u.full_name AS actor_name, l.before_values, l.after_values
			 FROM "AuditLog" l LEFT JOIN "User" u ON u.user_id = l.actor_user_id
			 WHERE ${where} ORDER BY l.occurred_at DESC, l.audit_id DESC LIMIT $2 OFFSET $3`, [activityId, limit, (page - 1) * limit]);
		return {
			total: Number(total.rows[0]?.n ?? 0),
			items: rows.map(r => toHistoryEntry({ entryId: r.id, occurredAt: r.occurred_at.toISOString(), action: r.action, reason: r.reason, actorName: r.actor_name, before: r.before_values, after: r.after_values }))
		};
	}

	async listAnnouncements(activityId: string, page: number, limit: number): Promise<{ items: Announcement[], total: number }> {
		const total = await this.pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM "ActivityAnnouncement" WHERE activity_id = $1', [activityId]);
		const { rows } = await this.pool.query<{ id: string, title: string, body: string, body_doc: RichDocument | null, published_at: Date, author: string | null }>(
			`SELECT a.announcement_id::text AS id, a.title, a.body, a.body_doc, a.published_at, u.full_name AS author
			 FROM "ActivityAnnouncement" a LEFT JOIN "User" u ON u.user_id = a.author_user_id
			 WHERE a.activity_id = $1 ORDER BY a.published_at DESC, a.announcement_id DESC LIMIT $2 OFFSET $3`, [activityId, limit, (page - 1) * limit]);
		return {
			total: Number(total.rows[0]?.n ?? 0),
			items: rows.map(r => ({ announcementId: r.id, activityId, title: r.title, message: r.body, bodyDoc: r.body_doc ?? textToDoc(r.body), publishedAt: r.published_at.toISOString(), authorName: r.author }))
		};
	}

	async announcement(activityId: string, announcementId: string): Promise<Announcement | null> {
		if (!isNumericId(announcementId)) return null;
		const { rows } = await this.pool.query<{ id: string, title: string, body: string, body_doc: RichDocument | null, published_at: Date, author: string | null }>(
			`SELECT a.announcement_id::text AS id, a.title, a.body, a.body_doc, a.published_at, u.full_name AS author
			 FROM "ActivityAnnouncement" a LEFT JOIN "User" u ON u.user_id = a.author_user_id WHERE a.activity_id = $1 AND a.announcement_id = $2`, [activityId, Number(announcementId)]);
		const r = rows[0];
		return r ? { announcementId: r.id, activityId, title: r.title, message: r.body, bodyDoc: r.body_doc ?? textToDoc(r.body), publishedAt: r.published_at.toISOString(), authorName: r.author } : null;
	}

	async createAnnouncement(input: AnnouncementInput): Promise<Announcement> {
		return withTransaction(this.pool, async client => {
			const { rows } = await client.query<{ id: string, published_at: Date }>(
				`INSERT INTO "ActivityAnnouncement" (activity_id, author_user_id, title, body, body_doc) VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING announcement_id::text AS id, published_at`,
				[input.activityId, input.actorUserId, input.title.trim(), input.message.trim(), jsonOrNull(input.bodyDoc ?? textToDoc(input.message.trim()))]);
			const row = rows[0]!;
			const origin = await originForActivity(client, input.actorUserId, input.activityId);
			await writeAudit(client, {
				actorUserId: input.actorUserId, entityType: 'ActivityAnnouncement', entityId: row.id, action: 'announcement.publish', reason: 'Announcement published',
				after: { activityId: input.activityId, title: input.title.trim(), ...origin }
			});
			return { announcementId: row.id, activityId: input.activityId, title: input.title.trim(), message: input.message.trim(), bodyDoc: input.bodyDoc ?? textToDoc(input.message.trim()), publishedAt: row.published_at.toISOString(), authorName: null };
		});
	}
}

class SessionInUse extends Error {}
