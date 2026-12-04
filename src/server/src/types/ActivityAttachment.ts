// Attachments of an activity (spec 007 D-050, D-051, D-063, D-077, D-079). Shaped like openapi.yaml 1.6.0.
import type { AttachmentMime } from '../helper/fileSignature.ts';
import type { ActorScope, ActivityStatus } from './ManagerActivity.ts';

export const MAX_FILES = 10;
export const MAX_INLINE_IMAGES = 20;

export interface AttachmentView {
	attachmentId: string,
	fileName: string,
	mimeType: AttachmentMime,
	sizeBytes: number,
	isInline: boolean,
	createdAt: string,
	uploadedByName: string | null
}

export interface StoredAttachment extends AttachmentView {
	activityId: string,
	storageKey: string
}

export interface NewAttachment {
	activityId: string,
	actorUserId: string,
	fileName: string,
	mimeType: AttachmentMime,
	sizeBytes: number,
	isInline: boolean,
	storageKey: string,
	actorScope?: ActorScope
}

export type CreateAttachmentOutcome =
	| { kind: 'ok', attachment: AttachmentView }
	| { kind: 'not_found' }
	| { kind: 'closed', status: ActivityStatus }
	| { kind: 'limit', what: 'files' | 'inline images', max: number };

export type RemoveAttachmentOutcome =
	| { kind: 'ok', storageKey: string }
	| { kind: 'not_found' }
	| { kind: 'closed', status: ActivityStatus }
	| { kind: 'in_use', where: string };

export interface ActivityAttachmentStore {
	/** Non-deleted attachments of an activity, oldest first: the downloadable files and the inline images apart. */
	list(activityId: string): Promise<{ files: AttachmentView[], inlineImages: AttachmentView[] }>,
	/** One non-deleted attachment of the activity with its storage key, or null. */
	find(activityId: string, attachmentId: string): Promise<StoredAttachment | null>,
	/** Status rule, both caps (under a lock on the activity row), the insert and the audit entry `activity.attachment_upload`, in one transaction. */
	create(input: NewAttachment): Promise<CreateAttachmentOutcome>,
	/** Status rule, the in-use rule for inline images, the soft delete and the audit entry `activity.attachment_delete`, in one transaction. */
	remove(input: { activityId: string, attachmentId: string, actorUserId: string, actorScope?: ActorScope }): Promise<RemoveAttachmentOutcome>
}
