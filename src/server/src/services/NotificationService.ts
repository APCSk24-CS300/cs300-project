import type {
	NotificationStore,
	NotificationPage,
	NotificationView,
	NotificationDeliveryView,
	QueueNotificationInput
} from '../types/Notification.ts';

export type NotificationError =
	| { kind: 'not_found' }
	| { kind: 'delivery_sent' }
	| { kind: 'delivery_exhausted' };

export class NotificationService {
	private readonly store: NotificationStore;

	constructor(store: NotificationStore) {
		this.store = store;
	}

	async list(recipientUserId: string, page: number, limit: number, unreadOnly: boolean): Promise<NotificationPage> {
		return this.store.list(recipientUserId, page, limit, unreadOnly);
	}

	async unreadCount(recipientUserId: string): Promise<number> {
		return this.store.unreadCount(recipientUserId);
	}

	async markRead(recipientUserId: string, notificationId: string): Promise<NotificationView | NotificationError> {
		const value = await this.store.markRead(recipientUserId, notificationId);
		return value ?? { kind: 'not_found' };
	}

	async retryEmail(recipientUserId: string, notificationId: string): Promise<NotificationDeliveryView | NotificationError> {
		const value = await this.store.retryEmail(recipientUserId, notificationId);
		if (!value) return { kind: 'not_found' };
		if (value.status === 'sent') return { kind: 'delivery_sent' };
		if (value.status === 'exhausted' || value.attemptCount >= 3) return { kind: 'delivery_exhausted' };
		return value;
	}

	async queue(input: QueueNotificationInput): Promise<boolean> {
		return this.store.queue(input);
	}

	async queueMany(inputs: QueueNotificationInput[]): Promise<number> {
		return this.store.queueMany(inputs);
	}
}
