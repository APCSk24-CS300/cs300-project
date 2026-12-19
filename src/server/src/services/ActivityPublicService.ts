import type { StoredAttachment } from '../types/ActivityAttachment.ts';
import type { ActivityPublicStore, StudentActivityDetail } from '../types/ManagerActivity.ts';

/** Student read of one activity (D-007). Drafts, ineligible and unknown activities are all "not found", so existence is not revealed. */
export class ActivityPublicService {
	private readonly store: ActivityPublicStore;

	constructor(store: ActivityPublicStore) {
		this.store = store;
	}

	get(activityId: string, userId: string): Promise<StudentActivityDetail | null> {
		return this.store.visible(activityId, userId);
	}

	/** A file or inline image of an activity this student may see, or null: draft, ineligible, deleted and unknown are all the same (D-052, D-073). */
	attachment(activityId: string, attachmentId: string, userId: string): Promise<StoredAttachment | null> {
		return this.store.attachment(activityId, attachmentId, userId);
	}
}
