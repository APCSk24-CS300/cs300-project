import type { Pool } from 'pg';
import type { AttachmentMime } from '../helper/fileSignature.ts';
import type { ActivityAttachmentStore, AttachmentView, CreateAttachmentOutcome, NewAttachment, RemoveAttachmentOutcome, StoredAttachment } from '../types/ActivityAttachment.ts';
import { MAX_FILES, MAX_INLINE_IMAGES } from '../types/ActivityAttachment.ts';
import type { ActivityStatus } from '../types/ManagerActivity.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import { originForActivity } from './ChangeOriginQuery.ts';

interface Row {
	attachment_id: string, activity_id: string, file_name: string, mime_type: string, size_bytes: number, is_inline: boolean,
	created_at: Date, storage_key: string, uploader: string | null
}

export const ATTACHMENT_SELECT = `SELECT t.attachment_id::text AS attachment_id, t.activity_id, t.file_name, t.mime_type, t.size_bytes, t.is_inline,
	t.created_at, t.storage_key, u.full_name AS uploader
	FROM "ActivityAttachment" t LEFT JOIN "User" u ON u.user_id = t.uploaded_by`;

export const toView = (r: Row): AttachmentView => ({
	attachmentId: r.attachment_id, fileName: r.file_name, mimeType: r.mime_type as AttachmentMime, sizeBytes: r.size_bytes, isInline: r.is_inline,
	createdAt: r.created_at.toISOString(), uploadedByName: r.uploader
});

const EDITABLE: ActivityStatus[] = ['draft', 'published', 'ongoing'];
const isId = (v: string): boolean => /^[0-9]{1,18}$/.test(v);

/**
 * The record of an activity's attachments (UC-18, spec 007). Every value is a bound parameter; an upload or a delete and its "AuditLog" row
 * commit or roll back together, and the caps are checked under a lock on the activity row so two uploads cannot both take the last place.
 */
export class ActivityAttachmentRepository implements ActivityAttachmentStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async list(activityId: string): Promise<{ files: AttachmentView[], inlineImages: AttachmentView[] }> {
		const { rows } = await this.pool.query<Row>(`${ATTACHMENT_SELECT} WHERE t.activity_id = $1 AND t.deleted_at IS NULL ORDER BY t.created_at, t.attachment_id`, [activityId]);
		return { files: rows.filter(r => !r.is_inline).map(toView), inlineImages: rows.filter(r => r.is_inline).map(toView) };
	}

	async find(activityId: string, attachmentId: string): Promise<StoredAttachment | null> {
		if (!isId(attachmentId)) return null;
		const { rows } = await this.pool.query<Row>(`${ATTACHMENT_SELECT} WHERE t.activity_id = $1 AND t.attachment_id = $2 AND t.deleted_at IS NULL`, [activityId, attachmentId]);
		const r = rows[0];
		return r ? { ...toView(r), activityId: r.activity_id, storageKey: r.storage_key } : null;
	}

	async create(input: NewAttachment): Promise<CreateAttachmentOutcome> {
		return withTransaction(this.pool, async (client): Promise<CreateAttachmentOutcome> => {
			const head = await client.query<{ status: ActivityStatus }>('SELECT status FROM "Activity" WHERE activity_id = $1 FOR UPDATE', [input.activityId]);
			if (head.rowCount === 0) return { kind: 'not_found' };
			const status = head.rows[0]!.status;
			if (!EDITABLE.includes(status)) return { kind: 'closed', status };
			const counts = await client.query<{ files: string, images: string }>(
				`SELECT COUNT(*) FILTER (WHERE NOT is_inline) AS files, COUNT(*) FILTER (WHERE is_inline) AS images
				 FROM "ActivityAttachment" WHERE activity_id = $1 AND deleted_at IS NULL`, [input.activityId]);
			if (input.isInline ? Number(counts.rows[0]!.images) >= MAX_INLINE_IMAGES : Number(counts.rows[0]!.files) >= MAX_FILES) {
				return input.isInline ? { kind: 'limit', what: 'inline images', max: MAX_INLINE_IMAGES } : { kind: 'limit', what: 'files', max: MAX_FILES };
			}
			const inserted = await client.query<{ id: string }>(
				`INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, is_inline, uploaded_by)
				 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING attachment_id::text AS id`,
				[input.activityId, input.fileName, input.mimeType, input.sizeBytes, input.storageKey, input.isInline, input.actorUserId]);
			const id = inserted.rows[0]!.id;
			const origin = await originForActivity(client, input.actorUserId, input.activityId);
			await writeAudit(client, {
				actorUserId: input.actorUserId, entityType: 'Activity', entityId: input.activityId, action: 'activity.attachment_upload', reason: 'Attachment uploaded',
				after: { attachmentId: id, fileName: input.fileName, mimeType: input.mimeType, sizeBytes: input.sizeBytes, isInline: input.isInline, ...origin }
			});
			const { rows } = await client.query<Row>(`${ATTACHMENT_SELECT} WHERE t.attachment_id = $1`, [id]);
			return { kind: 'ok', attachment: toView(rows[0]!) };
		});
	}

	async remove(input: { activityId: string, attachmentId: string, actorUserId: string }): Promise<RemoveAttachmentOutcome> {
		if (!isId(input.attachmentId)) return { kind: 'not_found' };
		return withTransaction(this.pool, async (client): Promise<RemoveAttachmentOutcome> => {
			const head = await client.query<{ status: ActivityStatus }>('SELECT status FROM "Activity" WHERE activity_id = $1 FOR UPDATE', [input.activityId]);
			if (head.rowCount === 0) return { kind: 'not_found' };
			const status = head.rows[0]!.status;
			const found = await client.query<Row>(`${ATTACHMENT_SELECT} WHERE t.activity_id = $1 AND t.attachment_id = $2 AND t.deleted_at IS NULL FOR UPDATE OF t`, [input.activityId, input.attachmentId]);
			const row = found.rows[0];
			if (!row) return { kind: 'not_found' };
			if (!EDITABLE.includes(status)) return { kind: 'closed', status };
			if (row.is_inline) {
				// the image is in use when a document that students can see, or any announcement, shows it (D-079)
				const path = '$.** ? (@.attachmentId == $id)';
				const vars = JSON.stringify({ id: input.attachmentId });
				const desc = await client.query(`SELECT 1 FROM "Activity" WHERE activity_id = $1 AND status IN ('published', 'ongoing', 'completed') AND description_doc IS NOT NULL AND jsonb_path_exists(description_doc, $2::jsonpath, $3::jsonb)`, [input.activityId, path, vars]);
				if ((desc.rowCount ?? 0) > 0) return { kind: 'in_use', where: 'the description of this activity' };
				const ann = await client.query<{ title: string }>(`SELECT title FROM "ActivityAnnouncement" WHERE activity_id = $1 AND body_doc IS NOT NULL AND jsonb_path_exists(body_doc, $2::jsonpath, $3::jsonb) ORDER BY announcement_id LIMIT 1`, [input.activityId, path, vars]);
				if ((ann.rowCount ?? 0) > 0) return { kind: 'in_use', where: `the announcement "${ann.rows[0]!.title}"` };
			}
			await client.query('UPDATE "ActivityAttachment" SET deleted_at = CURRENT_TIMESTAMP WHERE attachment_id = $1', [input.attachmentId]);
			const origin = await originForActivity(client, input.actorUserId, input.activityId);
			await writeAudit(client, {
				actorUserId: input.actorUserId, entityType: 'Activity', entityId: input.activityId, action: 'activity.attachment_delete', reason: 'Attachment deleted',
				before: { attachmentId: input.attachmentId, fileName: row.file_name, mimeType: row.mime_type, sizeBytes: row.size_bytes, isInline: row.is_inline },
				after: origin
			});
			return { kind: 'ok', storageKey: row.storage_key };
		});
	}
}
