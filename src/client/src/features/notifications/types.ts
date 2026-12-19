export type NotificationDeliveryStatus = 'pending' | 'retrying' | 'sent' | 'exhausted';

export interface NotificationDelivery {
	deliveryId: string;
	notificationId: string;
	channel: 'email';
	status: NotificationDeliveryStatus;
	attemptCount: number;
	lastError: string | null;
	sentAt: string | null;
	lastAttemptAt: string | null;
}

export interface NotificationItem {
	notificationId: string;
	recipientUserId: string;
	activityId: string | null;
	announcementId: string | null;
	appealId: string | null;
	targetType: string | null;
	targetId: string | null;
	type: string;
	message: string;
	createdAt: string;
	readAt: string | null;
	delivery: NotificationDelivery | null;
}

export interface NotificationPage {
	items: NotificationItem[];
	pagination: { page: number; limit: number; totalItems: number; totalPages: number };
	unreadCount: number;
}
