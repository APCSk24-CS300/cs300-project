import type {
	NotificationStore,
	NotificationView,
	NotificationPage,
	NotificationDeliveryView,
	QueueNotificationInput
} from '../../src/types/Notification.ts';

export class NotificationFakeStore implements NotificationStore {
	items: NotificationView[] = [];

	async resolveRecipients(input: {
		activityId?: string;
		includeConfirmed?: boolean;
		includeWaitlisted?: boolean;
		includeFollowers?: boolean;
		requestOwnerId?: string;
		managerUserId?: string;
	}): Promise<string[]> {
		const result = new Set<string>();
		if (input.requestOwnerId) result.add(input.requestOwnerId);
		if (input.managerUserId) result.add(input.managerUserId);
		return [...result];
	}

	async resolveTarget(recipientUserId: string, _targetType: import('../../src/types/Notification.ts').NotificationTargetType, targetId: string): Promise<boolean> {
		return this.items.some(item =>
			item.recipientUserId === recipientUserId &&
			(item.targetId === targetId || item.activityId === targetId)
		);
	}

	async markDeliverySent(notificationId: string): Promise<NotificationDeliveryView | null> {
		const item = this.items.find(value => value.notificationId === notificationId);
		if (!item?.delivery) return null;
		item.delivery.status = 'sent';
		item.delivery.sentAt = new Date().toISOString();
		item.delivery.lastError = null;
		return item.delivery;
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

	async markRead(recipientUserId: string, notificationId: string): Promise<NotificationView | null> {
		const item = this.items.find(value => value.recipientUserId === recipientUserId && value.notificationId === notificationId);
		if (!item) return null;
		item.readAt ??= new Date().toISOString();
		return item;
	}

	async retryEmail(recipientUserId: string, notificationId: string): Promise<NotificationDeliveryView | null> {
		const item = this.items.find(value => value.recipientUserId === recipientUserId && value.notificationId === notificationId);
		if (!item?.delivery) return null;
		if (item.delivery.status === 'sent') return item.delivery;
		item.delivery.attemptCount += 1;
		if (item.delivery.attemptCount >= 3) {
			item.delivery.status = 'exhausted';
			item.delivery.lastError = 'External email retry limit reached';
		} else {
			item.delivery.status = 'retrying';
			item.delivery.lastError = null;
		}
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
			delivery: {
				deliveryId: String(this.items.length + 1),
				notificationId: String(this.items.length + 1),
				channel: 'email',
				status: 'pending',
				attemptCount: 0,
				lastError: null,
				sentAt: null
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
