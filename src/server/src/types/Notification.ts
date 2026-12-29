export type NotificationTargetType =
	| 'activity'
	| 'registration'
	| 'waiting_list'
	| 'request'
	| 'appeal'
	| 'participation_verification'
	| 'announcement';

export type NotificationDeliveryStatus = 'pending' | 'retrying' | 'sent' | 'exhausted';
export type EmailDeliveryScope = 'all' | 'registered-activities' | 'other';

export interface EmailDeliveryResult {
	sent: boolean;
	error?: string;
	retryable?: boolean;
}

export interface RegistrationConfirmationRecipient {
	email: string;
	title: string;
	queuedAt: Date;
}

export interface RegisteredReminderRecipient extends RegistrationConfirmationRecipient {
	startsAt: Date;
}

export interface NotificationDeliveryView {
	deliveryId: string;
	notificationId: string;
	channel: 'email';
	status: NotificationDeliveryStatus;
	attemptCount: number;
	lastError: string | null;
	sentAt: string | null;
	lastAttemptAt: string | null;
}

export interface ClaimedNotificationDelivery {
	type: string;
	deliveryId: string;
	notificationId: string;
	recipientUserId: string;
	message: string;
	attemptCount: number;
	claimToken: string;
	eventKey?: string | null;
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
	/** False: create the notification but queue no email delivery (the recipient's preference). Default true. */
	emailEnabled?: boolean;
}

export interface NotificationPreferenceStore {
	get(userId: string): Promise<import('../helper/notificationPreferences.ts').NotificationPreferences>;
	getMany(userIds: string[]): Promise<Map<string, import('../helper/notificationPreferences.ts').NotificationPreferences>>;
	save(userId: string, preferences: import('../helper/notificationPreferences.ts').NotificationPreferences): Promise<void>;
}

export interface NotificationStore {
	list(recipientUserId: string, page: number, limit: number, unreadOnly: boolean): Promise<NotificationPage>;
	getOwned(recipientUserId: string, notificationId: string): Promise<NotificationView | null>;
	unreadCount(recipientUserId: string): Promise<number>;
	markRead(recipientUserId: string, notificationId: string): Promise<NotificationView | null>;
	claimOwnedEmailDelivery(recipientUserId: string, notificationId: string, includeManagedRequests?: boolean): Promise<ClaimedNotificationDelivery | null>;
	claimPendingEmailDeliveries(limit: number, includeManagedRequests?: boolean, scope?: EmailDeliveryScope, testRecipient?: string): Promise<ClaimedNotificationDelivery[]>;
	deferRequestEmailAttempt?(notificationId: string, claimToken: string): Promise<void>;
	finishEmailAttempt(notificationId: string, claimToken: string, result: EmailDeliveryResult): Promise<NotificationDeliveryView | null>;
	getRegistrationConfirmationRecipient?(notificationId: string, recipientUserId: string): Promise<RegistrationConfirmationRecipient | null>;
	getRegisteredReminderRecipient?(notificationId: string, recipientUserId: string): Promise<RegisteredReminderRecipient | null>;
	listDueActivityReminders(now: Date, windowEnd: Date): Promise<QueueNotificationInput[]>;
	queue(input: QueueNotificationInput): Promise<boolean>;
	queueMany(inputs: QueueNotificationInput[]): Promise<number>;
	resolveRecipients(input: {
		activityId?: string;
		includeConfirmed?: boolean;
		includeWaitlisted?: boolean;
		includeFollowers?: boolean;
		requestOwnerId?: string;
		managerUserId?: string;
		includeManagers?: boolean;
	}): Promise<string[]>;
	resolveTarget(recipientUserId: string, targetType: NotificationTargetType, targetId: string): Promise<boolean>;
	resolveVerificationActivity?(recipientUserId: string, activityId: string): Promise<boolean>;
}
