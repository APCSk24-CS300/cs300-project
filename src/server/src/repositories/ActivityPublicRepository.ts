import type { Pool } from 'pg';
import { textToDoc } from '../helper/richDocument.ts';
import { ATTACHMENT_SELECT, toView } from './ActivityAttachmentRepository.ts';
import type { StoredAttachment } from '../types/ActivityAttachment.ts';
import type { RichDocument } from '../helper/richDocument.ts';
import type { ActivityPublicStore, ActivityStatus, Announcement, Session, StudentActivityDetail } from '../types/ManagerActivity.ts';

interface HeadRow {
	activity_id: string, title: string, description: string | null, description_doc: RichDocument | null, status: ActivityStatus, organization_name: string, registration_opens_at: Date | null,
	registration_closes_at: Date | null, cancellation_deadline: Date | null, capacity: number | null, was_published: boolean
}

/**
 * The student's read of one activity (spec 007 D-007, BR-ACT-07, BR-ACT-15). Visible: Published, Ongoing and Completed, and a Cancelled
 * activity that was published (it has a publish audit entry or registrations). Never a draft. Eligibility: no faculty rows means every
 * faculty and no year rows means every enrollment year; an account without a student record only sees unrestricted activities.
 */
export class ActivityPublicRepository implements ActivityPublicStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async visible(activityId: string, userId: string): Promise<StudentActivityDetail | null> {
		const head = await this.pool.query<HeadRow>(
			`SELECT a.activity_id, a.title, a.description, a.description_doc, a.status, o.name AS organization_name, a.registration_opens_at, a.registration_closes_at,
			        a.cancellation_deadline, a.capacity,
			        (EXISTS (SELECT 1 FROM "AuditLog" l WHERE l.entity_type = 'Activity' AND l.entity_id = a.activity_id AND l.action = 'activity.publish')
			         OR EXISTS (SELECT 1 FROM "Registration" r WHERE r.activity_id = a.activity_id)) AS was_published
			 FROM "Activity" a JOIN "Organization" o ON o.organization_id = a.organization_id
			 WHERE a.activity_id = $1
			   AND a.status <> 'draft'
			   AND (NOT EXISTS (SELECT 1 FROM "ActivityEligibility" e WHERE e.activity_id = a.activity_id)
			        OR EXISTS (SELECT 1 FROM "ActivityEligibility" e JOIN "Student" s ON s.faculty_id = e.faculty_id WHERE e.activity_id = a.activity_id AND s.user_id = $2))
			   AND (NOT EXISTS (SELECT 1 FROM "ActivityEligibleYear" y WHERE y.activity_id = a.activity_id)
			        OR EXISTS (SELECT 1 FROM "ActivityEligibleYear" y JOIN "Student" s ON s.enrollment_year = y.enrollment_year WHERE y.activity_id = a.activity_id AND s.user_id = $2))
			   AND (NOT EXISTS (SELECT 1 FROM "ActivityEligibleProgram" p WHERE p.activity_id = a.activity_id)
			        OR EXISTS (SELECT 1 FROM "ActivityEligibleProgram" p JOIN "Student" s ON s.program_id = p.program_id WHERE p.activity_id = a.activity_id AND s.user_id = $2))`,
			[activityId, userId]);
		const r = head.rows[0];
		if (!r || (r.status === 'cancelled' && !r.was_published)) return null;
		const sessions = await this.pool.query<{ id: string, starts_at: Date, ends_at: Date, location: string | null, access_mode: Session['accessMode'], access_link: string | null, capacity: number | null, room_id: string | null }>(
			`SELECT schedule_id::text AS id, starts_at, ends_at, location, access_mode, access_link, capacity, room_id::text AS room_id FROM "ActivitySchedule" WHERE activity_id = $1 ORDER BY starts_at, schedule_id`, [activityId]);
		const announcements = await this.pool.query<{ id: string, title: string, body: string, body_doc: RichDocument | null, published_at: Date, author: string | null }>(
			`SELECT a.announcement_id::text AS id, a.title, a.body, a.body_doc, a.published_at, u.full_name AS author FROM "ActivityAnnouncement" a
			 LEFT JOIN "User" u ON u.user_id = a.author_user_id WHERE a.activity_id = $1 ORDER BY a.published_at DESC, a.announcement_id DESC`, [activityId]);
		const files = await this.pool.query(`${ATTACHMENT_SELECT} WHERE t.activity_id = $1 AND t.deleted_at IS NULL AND NOT t.is_inline ORDER BY t.created_at, t.attachment_id`, [activityId]);
		return {
			activityId: r.activity_id, title: r.title, description: r.description, descriptionDoc: r.description_doc ?? (r.description ? textToDoc(r.description) : null), files: files.rows.map(toView), status: r.status, organizationName: r.organization_name,
			registrationOpensAt: r.registration_opens_at?.toISOString() ?? null, registrationClosesAt: r.registration_closes_at?.toISOString() ?? null,
			cancellationDeadline: r.cancellation_deadline?.toISOString() ?? null, capacity: r.capacity,
			sessions: sessions.rows.map(s => ({ sessionId: s.id, startsAt: s.starts_at.toISOString(), endsAt: s.ends_at.toISOString(), accessMode: s.access_mode, location: s.location, accessLink: s.access_link, capacity: s.capacity, roomId: s.room_id })),
			announcements: announcements.rows.map((a): Announcement => ({ announcementId: a.id, activityId, title: a.title, message: a.body, bodyDoc: a.body_doc ?? textToDoc(a.body), publishedAt: a.published_at.toISOString(), authorName: a.author }))
		};
	}

	/** An attachment (file or inline image) of an activity this account may see: the same visibility and eligibility rule as `visible`. */
	async attachment(activityId: string, attachmentId: string, userId: string): Promise<StoredAttachment | null> {
		if (!/^[0-9]{1,18}$/.test(attachmentId)) return null;
		if (!(await this.visible(activityId, userId))) return null;
		const { rows } = await this.pool.query(`${ATTACHMENT_SELECT} WHERE t.activity_id = $1 AND t.attachment_id = $2 AND t.deleted_at IS NULL`, [activityId, attachmentId]);
		const r = rows[0];
		return r ? { ...toView(r), activityId: r.activity_id as string, storageKey: r.storage_key as string } : null;
	}
}
