import type {
	NotificationStore,
	NotificationPage,
	NotificationView,
	NotificationDeliveryView,
	QueueNotificationInput
} from '../types/Notification.ts';
import type { EmailDeliveryClient } from '../clients/EmailClient.ts';

export type NotificationError =
	| { kind: 'not_found' }
	| { kind: 'delivery_sent' }
	| { kind: 'delivery_exhausted' };

export class NotificationService {
	private readonly store: NotificationStore;
	private readonly emailClient?: EmailDeliveryClient;

	constructor(store: NotificationStore, emailClient?: EmailDeliveryClient) {
		this.store = store;
		this.emailClient = emailClient;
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
		const unique = new Map<string, QueueNotificationInput>();
		for (const input of inputs) unique.set(`${input.recipientUserId}\u0000${input.eventKey}`, input);
		return this.store.queueMany([...unique.values()]);
	}

	async resolveRecipients(input: {
		activityId?: string;
		includeConfirmed?: boolean;
		includeWaitlisted?: boolean;
		includeFollowers?: boolean;
		requestOwnerId?: string;
		managerUserId?: string;
	}): Promise<string[]> {
		return this.store.resolveRecipients(input);
	}

	async queueRequestEvent(input: {
		recipientUserId: string;
		requestId: string;
		eventKey: string;
		type: 'request_submitted' | 'request_decision' | 'request_assigned' | 'request_updated';
		message: string;
	}): Promise<boolean> {
		return this.queue({
			recipientUserId: input.recipientUserId,
			eventKey: input.eventKey,
			targetType: 'request',
			targetId: input.requestId,
			type: input.type,
			message: input.message
		});
	}

	async queueVerificationEvent(input: {
		managerUserId: string;
		verificationId: string;
		eventKey: string;
		overdue: boolean;
		message: string;
	}): Promise<boolean> {
		return this.queue({
			recipientUserId: input.managerUserId,
			eventKey: input.eventKey,
			targetType: 'participation_verification',
			targetId: input.verificationId,
			type: input.overdue ? 'participation_verification_overdue' : 'participation_verification_reminder',
			message: input.message
		});
	}

	async resolveTarget(recipientUserId: string, targetType: import('../types/Notification.ts').NotificationTargetType, targetId: string): Promise<boolean> {
		return this.store.resolveTarget(recipientUserId, targetType, targetId);
	}
}
