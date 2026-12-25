import { withDefaults, type NotificationPreferences } from '../../src/helper/notificationPreferences.ts';
import type {
	NotificationPreferenceStore,
	NotificationStore,
	NotificationView,
	NotificationPage,
	NotificationDeliveryView,
	ClaimedNotificationDelivery,
	QueueNotificationInput
} from '../../src/types/Notification.ts';

export class NotificationFakeStore implements NotificationStore {
	items: NotificationView[] = [];
	dueReminderInputs: QueueNotificationInput[] = [];
	missingTargets = new Set<string>();
	private readonly activeClaims = new Set<string>();

	async resolveRecipients(input: {
		activityId?: string;
		includeConfirmed?: boolean;
		includeWaitlisted?: boolean;
		includeFollowers?: boolean;
		requestOwnerId?: string;
		managerUserId?: string;
		includeManagers?: boolean;
	}): Promise<string[]> {
		const result = new Set<string>();
		if (input.requestOwnerId) result.add(input.requestOwnerId);
		if (input.managerUserId) result.add(input.managerUserId);
		return [...result];
	}

	async resolveTarget(recipientUserId: string, _targetType: import('../../src/types/Notification.ts').NotificationTargetType, targetId: string): Promise<boolean> {
		return !this.missingTargets.has(targetId) && this.items.some(item =>
			item.recipientUserId === recipientUserId &&
			(item.targetId === targetId || item.activityId === targetId)
		);
	}

	private claim(item: NotificationView): ClaimedNotificationDelivery | null {
		if (!item.delivery || item.delivery.status === 'sent' || item.delivery.status === 'exhausted' || item.delivery.attemptCount >= 3 || this.activeClaims.has(item.notificationId)) return null;
		const claimToken = `claim-${item.notificationId}-${item.delivery.attemptCount + 1}`;
		this.activeClaims.add(item.notificationId);
		item.delivery.status = 'retrying';
		item.delivery.attemptCount += 1;
		item.delivery.lastAttemptAt = new Date().toISOString();
		item.delivery.lastError = null;
		return {
			deliveryId: item.delivery.deliveryId, notificationId: item.notificationId,
			recipientUserId: item.recipientUserId, message: item.message,
			type: item.type, attemptCount: item.delivery.attemptCount, claimToken
		};
	}

	async list(recipientUserId: string, page: number, limit: number, unreadOnly: boolean): Promise<NotificationPage> {
		const owned = this.items.filter(item => item.recipientUserId === recipientUserId && (!unreadOnly || item.readAt === null));
		const offset = (page - 1) * limit;
		return {
			items: owned.slice(offset, offset + limit),
			page,
			limit,
			total: owned.length,
			unreadCount: owned.filter(item => item.readAt === null).length
		};
	}

	async unreadCount(recipientUserId: string): Promise<number> {
		return this.items.filter(item => item.recipientUserId === recipientUserId && item.readAt === null).length;
	}

	async getOwned(recipientUserId: string, notificationId: string): Promise<NotificationView | null> {
		return this.items.find(value => value.recipientUserId === recipientUserId && value.notificationId === notificationId) ?? null;
	}

	async markRead(recipientUserId: string, notificationId: string): Promise<NotificationView | null> {
		const item = this.items.find(value => value.recipientUserId === recipientUserId && value.notificationId === notificationId);
		if (!item) return null;
		item.readAt ??= new Date().toISOString();
		return item;
	}

	async claimOwnedEmailDelivery(recipientUserId: string, notificationId: string): Promise<ClaimedNotificationDelivery | null> {
		const item = this.items.find(value => value.recipientUserId === recipientUserId && value.notificationId === notificationId);
		return item ? this.claim(item) : null;
	}

	async claimPendingEmailDeliveries(limit: number): Promise<ClaimedNotificationDelivery[]> {
		const claimed: ClaimedNotificationDelivery[] = [];
		for (const item of this.items) {
			if (claimed.length >= limit) break;
			const result = this.claim(item);
			if (result) claimed.push(result);
		}
		return claimed;
	}

	async listDueActivityReminders(_now: Date, _windowEnd: Date): Promise<QueueNotificationInput[]> {
		return this.dueReminderInputs;
	}

	async finishEmailAttempt(notificationId: string, claimToken: string, result: { sent: boolean; error?: string }): Promise<NotificationDeliveryView | null> {
		const item = this.items.find(value => value.notificationId === notificationId);
		if (!item?.delivery || !this.activeClaims.has(notificationId) || claimToken !== `claim-${notificationId}-${item.delivery.attemptCount}`) return null;
		this.activeClaims.delete(notificationId);
		item.delivery.status = result.sent ? 'sent' : item.delivery.attemptCount >= 3 ? 'exhausted' : 'retrying';
		item.delivery.lastError = result.sent ? null : result.error ?? 'External Email Service failed';
		item.delivery.sentAt = result.sent ? new Date().toISOString() : null;
		return item.delivery;
	}

	async queue(input: QueueNotificationInput): Promise<boolean> {
		if (this.items.some(item => item.recipientUserId === input.recipientUserId && item.eventKey === input.eventKey)) return false;
		this.items.push({
			notificationId: String(this.items.length + 1),
			recipientUserId: input.recipientUserId,
			activityId: input.activityId ?? null,
			announcementId: input.announcementId?.toString() ?? null,
			appealId: input.appealId?.toString() ?? null,
			eventKey: input.eventKey,
			targetType: input.targetType ?? null,
			targetId: input.targetId ?? null,
			type: input.type,
			message: input.message,
			createdAt: new Date().toISOString(),
			readAt: null,
			delivery: input.emailEnabled === false ? null : {
				deliveryId: String(this.items.length + 1),
				notificationId: String(this.items.length + 1),
				channel: 'email',
				status: 'pending',
				attemptCount: 0,
				lastError: null,
				sentAt: null,
				lastAttemptAt: null
			}
		});
		return true;
	}

	async queueMany(inputs: QueueNotificationInput[]): Promise<number> {
		let created = 0;
		for (const input of inputs) if (await this.queue(input)) created++;
		return created;
	}
}

export class NotificationPreferenceFakeStore implements NotificationPreferenceStore {
	readonly saved = new Map<string, NotificationPreferences>();
	failReads = false;

	async get(userId: string) {
		return this.saved.get(userId) ?? withDefaults(null);
	}

	async getMany(userIds: string[]) {
		if (this.failReads) throw new Error('relation "NotificationPreference" does not exist');
		return new Map(userIds.flatMap(id => (this.saved.has(id) ? [[id, this.saved.get(id)!] as const] : [])));
	}

	async save(userId: string, preferences: NotificationPreferences) {
		this.saved.set(userId, structuredClone(preferences));
	}
}
