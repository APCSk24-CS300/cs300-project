import type {
	NotificationStore,
	NotificationPage,
	NotificationView,
	NotificationDeliveryView,
	QueueNotificationInput
} from '../types/Notification.ts';
import type { EmailDeliveryClient } from '../clients/EmailClient.ts';
import type { RequestNoticeAccess } from './RequestNotificationAccess.ts';
import { isManagedRequestNotice } from '../helper/notificationNotices.ts';

export type NotificationError =
	| { kind: 'not_found' }
	| { kind: 'delivery_sent' }
	| { kind: 'delivery_exhausted' }
	| { kind: 'delivery_in_progress' };

export class NotificationService {
	private readonly store: NotificationStore;
	private readonly emailClient?: EmailDeliveryClient;

	constructor(store: NotificationStore, emailClient?: EmailDeliveryClient, private readonly requestAccess?: RequestNoticeAccess) {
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
		const item = await this.store.getOwned(recipientUserId, notificationId);
		if (!item?.delivery) return { kind: 'not_found' };
		const managed = isManagedRequestNotice(item.eventKey);
		if (managed && (!this.canSendRequests() || !await this.requestGrant(notificationId,recipientUserId,'email'))) return { kind:'not_found' };
		if (item.delivery.status === 'sent') return { kind: 'delivery_sent' };
		if (item.delivery.status === 'exhausted' || item.delivery.attemptCount >= 3) return { kind: 'delivery_exhausted' };
		const attempt = await this.store.claimOwnedEmailDelivery(recipientUserId,notificationId,managed);
		if (!attempt) return { kind: 'delivery_in_progress' };
		return await this.dispatch(attempt) ?? { kind:'not_found' };
	}

	async processPendingEmailDeliveries(limit = 100): Promise<number> {
		const attempts = await this.store.claimPendingEmailDeliveries(limit,this.canSendRequests());
		await Promise.all(attempts.map(attempt => this.dispatch(attempt)));
		return attempts.length;
	}

	async queueDueActivityReminders(now = new Date()): Promise<number> {
		const windowEnd = new Date(now.getTime() + 72 * 60 * 60 * 1000);
		const reminders = await this.store.listDueActivityReminders(now, windowEnd);
		return this.queueMany(reminders);
	}

	private canSendRequests() {
		return !!(this.requestAccess && this.store.deferRequestEmailAttempt && this.emailClient &&
			(this.emailClient.available?.() ?? true));
	}

	private async requestGrant(id: string, recipient: string, purpose: 'email'|'target') {
		try { return await this.requestAccess?.(id,recipient,purpose) ?? null; }
		catch { return null; }
	}

	private async dispatch(attempt: import('../types/Notification.ts').ClaimedNotificationDelivery): Promise<NotificationDeliveryView | null> {
		const managed = isManagedRequestNotice(attempt.eventKey);
		if (managed && (!this.canSendRequests() || !await this.requestGrant(attempt.notificationId,attempt.recipientUserId,'email'))) {
			await this.store.deferRequestEmailAttempt?.(attempt.notificationId,attempt.claimToken);
			return null;
		}
		const result = this.emailClient
			? await this.emailClient.send({ recipientUserId: attempt.recipientUserId, message: attempt.message,
				...(managed && { idempotencyKey:'notification-email:'+attempt.notificationId }) })
			: { sent: false, error: 'External Email Service is not configured' };
		const delivery = await this.store.finishEmailAttempt(attempt.notificationId,attempt.claimToken,
			managed && !result.sent ? { sent:false,error:'External Email Service failed' } : result);
		if (!delivery) throw new Error('Notification delivery claim expired before it could be completed');
		return delivery;
	}

	async resolveNotificationTarget(recipientUserId: string, role: 'student' | 'manager', notificationId: string): Promise<{ available: boolean; href: string | null } | NotificationError> {
		const item = await this.store.getOwned(recipientUserId, notificationId);
		if (!item) return { kind: 'not_found' };
		if (isManagedRequestNotice(item.eventKey)) {
			const target = await this.requestGrant(notificationId,recipientUserId,'target');
			return { available:!!target,href:target?.href ?? null };
		}
		if (!item.targetType || !item.targetId) return { available: false, href: null };
		if (!await this.store.resolveTarget(recipientUserId, item.targetType, item.targetId)) return { available: false, href: null };
		if (['activity', 'announcement'].includes(item.targetType)) {
			return { available: true, href: role === 'student' ? `/student/activities/${encodeURIComponent(item.targetId)}` : `/manager/activities/${encodeURIComponent(item.targetId)}` };
		}
		if (['registration', 'waiting_list'].includes(item.targetType) && role === 'student') {
			return { available: true, href: `/student/activities/${encodeURIComponent(item.targetId)}` };
		}
		return { available: false, href: null };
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
		includeManagers?: boolean;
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
