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
}
