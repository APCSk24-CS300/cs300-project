import { randomUUID } from 'node:crypto';
import type { FlagNotifier } from '../ai/flags/FlagService.ts';
import type { FlagReviewerStore } from '../repositories/AiFlagReviewerRepository.ts';
import type { QueueNotificationInput } from '../types/Notification.ts';

/** `Notification.type` of the notice; the client links it to the review page (/admin/ai-flags). */
export const AI_FLAG_NOTIFICATION_TYPE = 'ai_flag_created';
/** No names, ids or question text: the reviewer opens the queue to see the redacted content. */
export const AI_FLAG_NOTIFICATION_MESSAGE = 'A question to the AI assistant was blocked and saved for review. Open AI flag review to check it.';

/**
 * Tells the administrators who review AI flags that a new one is waiting (design 7.3): one in-app notification each,
 * skipped for a reviewer who has not read the previous one yet, so a burst of flags is one notice. No email.
 */
export class AiFlagNotifier implements FlagNotifier {
	private readonly reviewers: FlagReviewerStore;
	private readonly notifications: { queueMany(inputs: QueueNotificationInput[]): Promise<number> };

	/**
	 * @param {FlagReviewerStore} reviewers - Who holds <code>ai.flags.review</code> and has no unread AI flag notice.
	 * @param {{ queueMany }} notifications - The notification service (or its store).
	 *
	 * @example <caption>Production (see app.ts)</caption>
	 * new AiFlagNotifier(new AiFlagReviewerRepository(DbConnection.pool), notificationService);
	 */
	constructor(reviewers: FlagReviewerStore, notifications: { queueMany(inputs: QueueNotificationInput[]): Promise<number> }) {
		this.reviewers = reviewers;
		this.notifications = notifications;
	}

	/**
	 * Queues the notice for every reviewer who needs it. Throws on a database error; <code>FlagService</code> catches it.
	 * @returns {Promise<void>}
	 */
	async flagCreated(): Promise<void> {
		const recipients = await this.reviewers.reviewersToNotify(AI_FLAG_NOTIFICATION_TYPE);
		if (recipients.length === 0) return;
		const eventKey = `ai-flag:${randomUUID()}`;
		await this.notifications.queueMany(recipients.map(recipientUserId => ({
			recipientUserId,
			eventKey,
			type: AI_FLAG_NOTIFICATION_TYPE,
			message: AI_FLAG_NOTIFICATION_MESSAGE,
			emailEnabled: false
		})));
	}
}
