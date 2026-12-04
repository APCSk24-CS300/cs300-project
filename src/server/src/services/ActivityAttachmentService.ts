import { ATTACHMENT_MIMES, IMAGE_MIMES, sniffMime } from '../helper/fileSignature.ts';
import type { AttachmentMime } from '../helper/fileSignature.ts';
import type { ActivityAttachmentStore, AttachmentView, StoredAttachment } from '../types/ActivityAttachment.ts';
import type { Activity, ActorScope, FieldError, ManagerActivityStore } from '../types/ManagerActivity.ts';
import type { ActorContext } from './ManagerActivityService.ts';
import type { AttachmentFileStorage } from './ActivityAttachmentStorage.ts';

export type ScopeOutcome = { kind: 'ok', activity: Activity, actorScope?: ActorScope } | { kind: 'not_found' } | { kind: 'forbidden' };

export type ListResult = { kind: 'ok', files: AttachmentView[], inlineImages: AttachmentView[] } | { kind: 'not_found' };
export type UploadResult =
	| { kind: 'ok', attachment: AttachmentView }
	| { kind: 'not_found' }
	| { kind: 'forbidden' }
	| { kind: 'unsupported', message: string }
	| { kind: 'invalid', errors: FieldError[] }
	| { kind: 'closed', status: string }
	| { kind: 'limit', what: string, max: number };
export type DownloadResult = { kind: 'ok', attachment: StoredAttachment, bytes: Buffer } | { kind: 'not_found' };
export type DeleteResult =
	| { kind: 'ok' }
	| { kind: 'not_found' }
	| { kind: 'forbidden' }
	| { kind: 'closed', status: string }
	| { kind: 'in_use', where: string };

export const NAME_MAX = 255;

/**
 * Attachments of an activity (UC-18, spec 007 D-050 to D-052, D-063, D-073, D-077, D-079). Check order after the middleware chain: scope
 * (404 outside the manager's organizations, 403 for a write without the ActivityManage link unless office, D-055), validation (type from the
 * file signature, name), then state and caps in the store's transaction. The file is written only after the checks and removed again when the
 * store refuses it, so a refused upload leaves nothing on disk.
 */
export class ActivityAttachmentService {
	private readonly activities: ManagerActivityStore;
	private readonly attachments: ActivityAttachmentStore;
	private readonly storage: AttachmentFileStorage;

	constructor(activities: ManagerActivityStore, attachments: ActivityAttachmentStore, storage: AttachmentFileStorage) {
		this.activities = activities;
		this.attachments = attachments;
		this.storage = storage;
	}

	private async scoped(activityId: string, actor: ActorContext, write: boolean, action: string): Promise<ScopeOutcome> {
		const activity = await this.activities.find(activityId, actor.actorUserId);
		if (!activity) return { kind: 'not_found' };
		const scope = await this.activities.scopeFor(actor.actorUserId);
		if (!scope.organizationIds.includes(activity.organizationId)) {
			await this.activities.recordDenied(actor.actorUserId, 'Activity', activityId, action);
			return { kind: 'not_found' };
		}
		if (write && !activity.canManage && !scope.office) {
			await this.activities.recordDenied(actor.actorUserId, 'Activity', activityId, action);
			return { kind: 'forbidden' };
		}
		const actorScope: ActorScope | undefined = write && !activity.canManage && scope.office ? 'office-override' : undefined;
		return { kind: 'ok', activity: { ...activity, canManage: activity.canManage || scope.office }, actorScope };
	}

	/** The scope check of a write, before the body of an upload is read: 404 outside the scope, 403 without the link (D-055). */
	async authorizeWrite(activityId: string, actor: ActorContext): Promise<ScopeOutcome> {
		return this.scoped(activityId, actor, true, 'attachment.upload');
	}

	async list(activityId: string, actor: ActorContext): Promise<ListResult> {
		const scope = await this.scoped(activityId, actor, false, 'attachment.read');
		if (scope.kind !== 'ok') return { kind: 'not_found' };
		return { kind: 'ok', ...(await this.attachments.list(activityId)) };
	}

	async download(activityId: string, attachmentId: string, actor: ActorContext): Promise<DownloadResult> {
		const scope = await this.scoped(activityId, actor, false, 'attachment.read');
		if (scope.kind !== 'ok') return { kind: 'not_found' };
		return this.read(await this.attachments.find(activityId, attachmentId));
	}

	/** The bytes of an attachment the caller was already allowed to see (the student route checks visibility first). */
	async read(attachment: StoredAttachment | null): Promise<DownloadResult> {
		if (!attachment) return { kind: 'not_found' };
		const bytes = await this.storage.read(attachment.storageKey);
		return bytes ? { kind: 'ok', attachment, bytes } : { kind: 'not_found' };
	}

	async upload(activityId: string, file: { fileName: string, declaredMime: string, buffer: Buffer, inline: boolean }, actor: ActorContext): Promise<UploadResult> {
		const scope = await this.scoped(activityId, actor, true, 'attachment.upload');
		if (scope.kind !== 'ok') return scope;
		const name = file.fileName.replace(/[\u0000-\u001f\u007f]/g, '').split(/[\\/]/).pop()!.trim();
		const errors: FieldError[] = [];
		if (name === '') errors.push({ field: 'file', code: 'REQUIRED', message: 'The file needs a name' });
		else if (name.length > NAME_MAX) errors.push({ field: 'file', code: 'TOO_LONG', message: `Use a file name of at most ${NAME_MAX} characters` });
		if (file.buffer.length === 0) errors.push({ field: 'file', code: 'REQUIRED', message: 'The file is empty' });
		if (errors.length > 0) return { kind: 'invalid', errors };
		const real = sniffMime(file.buffer);
		if (!real || !ATTACHMENT_MIMES.includes(file.declaredMime as AttachmentMime) && !file.declaredMime.startsWith('application/octet-stream')) {
			return { kind: 'unsupported', message: 'Upload a PDF, PNG, JPEG or WEBP file' };
		}
		if (file.declaredMime !== real && !file.declaredMime.startsWith('application/octet-stream')) {
			return { kind: 'invalid', errors: [{ field: 'file', code: 'TYPE_MISMATCH', message: 'The file content is not what its type says' }] };
		}
		if (file.inline && !IMAGE_MIMES.includes(real)) return { kind: 'invalid', errors: [{ field: 'inline', code: 'INVALID_VALUE', message: 'An image inside the text must be PNG, JPEG or WEBP' }] };
		const storageKey = await this.storage.save(file.buffer);
		try {
			const out = await this.attachments.create({
				activityId, actorUserId: actor.actorUserId, fileName: name, mimeType: real, sizeBytes: file.buffer.length, isInline: file.inline, storageKey, actorScope: scope.actorScope
			});
			if (out.kind === 'ok') return out;
			await this.storage.remove(storageKey);
			if (out.kind === 'closed') return { kind: 'closed', status: out.status };
			if (out.kind === 'limit') return out;
			return { kind: 'not_found' };
		} catch (error) {
			await this.storage.remove(storageKey).catch(() => undefined);
			throw error;
		}
	}

	async remove(activityId: string, attachmentId: string, actor: ActorContext): Promise<DeleteResult> {
		const scope = await this.scoped(activityId, actor, true, 'attachment.delete');
		if (scope.kind !== 'ok') return scope;
		const out = await this.attachments.remove({ activityId, attachmentId, actorUserId: actor.actorUserId, actorScope: scope.actorScope });
		// a soft delete (D-051): the record is marked deleted and is never served again; the file stays on disk
		return out.kind === 'ok' ? { kind: 'ok' } : out;
	}
}
