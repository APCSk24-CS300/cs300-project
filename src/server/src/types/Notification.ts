export type NotificationTargetType =
	| 'activity'
	| 'registration'
	| 'waiting_list'
	| 'request'
	| 'appeal'
	| 'participation_verification'
	| 'announcement';

export type NotificationDeliveryStatus = 'pending' | 'retrying' | 'sent' | 'exhausted';

export interface NotificationDeliveryView {
	deliveryId: string;
	notificationId: string;
	channel: 'email';
	status: NotificationDeliveryStatus;
	attemptCount: number;
	lastError: string | null;
	sentAt: string | null;
}

export interface NotificationView {
	notificationId: string;
	recipientUserId: string;
	activityId: string | null;
	announcementId: string | null;
	appealId: string | null;
	eventKey: string | null;
	targetType: NotificationTargetType | null;
	targetId: string | null;
	type: string;
	message: string;
	createdAt: string;
	readAt: string | null;
	delivery: NotificationDeliveryView | null;
}

export interface NotificationPage {
	items: NotificationView[];
	page: number;
	limit: number;
	total: number;
	unreadCount: number;
}

export interface QueueNotificationInput {
	recipientUserId: string;
	eventKey: string;
	activityId?: string | null;
	announcementId?: number | null;
	appealId?: number | null;
	targetType?: NotificationTargetType | null;
	targetId?: string | null;
	type: string;
	message: string;
}

export interface NotificationStore {
	list(recipientUserId: string, page: number, limit: number, unreadOnly: boolean): Promise<NotificationPage>;
	unreadCount(recipientUserId: string): Promise<number>;
	markRead(recipientUserId: string, notificationId: string): Promise<NotificationView | null>;
	retryEmail(recipientUserId: string, notificationId: string): Promise<NotificationDeliveryView | null>;
	queue(input: QueueNotificationInput): Promise<boolean>;
	queueMany(inputs: QueueNotificationInput[]): Promise<number>;
	resolveRecipients(input: {
		activityId?: string;
		includeConfirmed?: boolean;
		includeWaitlisted?: boolean;
		includeFollowers?: boolean;
		requestOwnerId?: string;
		managerUserId?: string;
	}): Promise<string[]>;
	resolveTarget(recipientUserId: string, targetType: NotificationTargetType, targetId: string): Promise<boolean>;
	markDeliverySent(notificationId: string): Promise<NotificationDeliveryView | null>;
}
