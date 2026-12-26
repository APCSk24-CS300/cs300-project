import type {
	NotificationStore,
	NotificationPreferenceStore,
	NotificationPage,
	NotificationView,
	NotificationDeliveryView,
	ClaimedNotificationDelivery,
	EmailDeliveryResult,
	QueueNotificationInput
} from '../types/Notification.ts';
import type { EmailDeliveryClient } from '../clients/EmailClient.ts';
import type { RegisteredReminderEmailClient } from '../clients/RegisteredReminderEmailClient.ts';
import type { RequestNoticeAccess } from './RequestNotificationAccess.ts';
import { isManagedRequestNotice, isVerificationDeadlineNotice } from '../helper/notificationNotices.ts';
import {
	applyPatch,
	defaultPreferences,
	preferenceTypeOf,
	validatePatch,
	type NotificationPreferences
} from '../helper/notificationPreferences.ts';

export type NotificationError =
	| { kind: 'not_found' }
	| { kind: 'delivery_sent' }
	| { kind: 'delivery_exhausted' }
	| { kind: 'delivery_in_progress' };

export class NotificationService {
	private readonly store: NotificationStore;
	private readonly emailClient?: EmailDeliveryClient;
	private readonly preferences?: NotificationPreferenceStore;

	constructor(
		store: NotificationStore,
		emailClient?: EmailDeliveryClient,
		preferences?: NotificationPreferenceStore,
		private readonly requestAccess?: RequestNoticeAccess,
		private readonly reminderEmail?: RegisteredReminderEmailClient
	) {
		this.store = store;
		this.emailClient = emailClient;
		this.preferences = preferences;
	}

	async getPreferences(userId: string): Promise<NotificationPreferences> {
		return this.preferences ? this.preferences.get(userId) : defaultPreferences();
	}

	async updatePreferences(userId: string, body: unknown): Promise<NotificationPreferences | { kind: 'invalid'; code: string; message: string }> {
		const checked = validatePatch(body);
		if (!checked.ok) return { kind: 'invalid', code: checked.code, message: checked.message };
		if (!this.preferences) return { kind: 'invalid', code: 'INVALID_PREFERENCES', message: 'Preferences cannot be saved right now' };
		const next = applyPatch(await this.preferences.get(userId), checked.patch);
		await this.preferences.save(userId, next);
		return next;
	}

	/**
	 * Applies each recipient's preferences: no in-app notification when `inApp` is off (never for the locked
	 * types), and no email delivery when `email` is off. Types the user cannot configure pass unchanged.
	 * If preferences cannot be read, everything is delivered: a missed notice is worse than an extra one.
	 */
	private async applyPreferences(inputs: QueueNotificationInput[]): Promise<QueueNotificationInput[]> {
		if (!this.preferences || inputs.length === 0) return inputs;
		let saved: Map<string, NotificationPreferences>;
		try {
			saved = await this.preferences.getMany([...new Set(inputs.map(input => input.recipientUserId))]);
		} catch (error) {
			console.error(`[NOTIFICATION] ${new Date().toISOString()} kind=preferences_unavailable`, error);
			return inputs;
		}
		const kept: QueueNotificationInput[] = [];
		for (const input of inputs) {
			const type = preferenceTypeOf(input.type);
			const cells = type ? (saved.get(input.recipientUserId) ?? defaultPreferences()).matrix[type] : null;
			if (cells && !cells.inApp) continue;
			kept.push(cells && !cells.email ? { ...input, emailEnabled: false } : input);
		}
		return kept;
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
		const testRecipient = this.reminderEmail?.testRecipient;
		if (testRecipient && item.type === 'registration_confirmed') {
			const recipient = await this.store.getRegistrationConfirmationRecipient?.(notificationId, recipientUserId);
			if (recipient?.email.toLowerCase() !== testRecipient) return { kind: 'not_found' };
		}
		if (testRecipient && item.eventKey?.startsWith('activity_reminder:')) {
			const recipient = await this.store.getRegisteredReminderRecipient?.(notificationId, recipientUserId);
			if (recipient?.email.toLowerCase() !== testRecipient) return { kind: 'not_found' };
		}
		const attempt = await this.store.claimOwnedEmailDelivery(recipientUserId,notificationId,managed);
		if (!attempt) return { kind: 'delivery_in_progress' };
		return await this.dispatch(attempt) ?? { kind:'not_found' };
	}

	async processPendingEmailDeliveries(limit = 100): Promise<number> {
		const reminderEmail = this.reminderEmail?.available() ? this.reminderEmail : null;
		const sendWebhook = this.emailClient && (this.emailClient.available?.() ?? true);
		const webhook = sendWebhook
			? await this.store.claimPendingEmailDeliveries(limit, this.canSendRequests(),
				reminderEmail || this.reminderEmail?.testRecipient ? 'other' : 'all')
			: [];
		const registeredActivities = reminderEmail
			? await this.store.claimPendingEmailDeliveries(Math.min(limit, 5), false, 'registered-activities', reminderEmail.testRecipient)
			: [];
		await Promise.all([...webhook, ...registeredActivities].map(attempt => this.dispatch(attempt)));
		return webhook.length + registeredActivities.length;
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

	private async sendRegisteredReminder(attempt: ClaimedNotificationDelivery, client: RegisteredReminderEmailClient): Promise<EmailDeliveryResult> {
		try {
			const recipient = await this.store.getRegisteredReminderRecipient?.(attempt.notificationId, attempt.recipientUserId);
			const { inApp, email } = (await this.getPreferences(attempt.recipientUserId)).matrix.activity_reminder;
			if (!recipient || !inApp || !email) {
				return { sent: false, error: 'Registration or reminder preference no longer eligible', retryable: false };
			}
			return await client.send(attempt.notificationId, recipient);
		} catch {
			return { sent: false, error: 'Could not verify the reminder recipient' };
		}
	}

	private async sendRegistrationConfirmation(attempt: ClaimedNotificationDelivery, client: RegisteredReminderEmailClient): Promise<EmailDeliveryResult> {
		try {
			const { email } = (await this.getPreferences(attempt.recipientUserId)).matrix.registration_result;
			const recipient = email && await this.store.getRegistrationConfirmationRecipient?.(attempt.notificationId, attempt.recipientUserId);
			if (!recipient) {
				return { sent: false, error: 'Registration or confirmation preference no longer eligible', retryable: false };
			}
			return await client.sendConfirmation(attempt.notificationId, recipient);
		} catch {
			return { sent: false, error: 'Could not verify the registration confirmation recipient' };
		}
	}

	private async dispatch(attempt: ClaimedNotificationDelivery): Promise<NotificationDeliveryView | null> {
		const managed = isManagedRequestNotice(attempt.eventKey);
		if (managed && (!this.canSendRequests() || !await this.requestGrant(attempt.notificationId,attempt.recipientUserId,'email'))) {
			await this.store.deferRequestEmailAttempt?.(attempt.notificationId,attempt.claimToken);
			return null;
		}
		let result: EmailDeliveryResult = { sent: false, error: 'External Email Service is not configured' };
		if (attempt.type === 'registration_confirmed' && this.reminderEmail?.available()) {
			result = await this.sendRegistrationConfirmation(attempt, this.reminderEmail);
		} else if (attempt.eventKey?.startsWith('activity_reminder:') && this.reminderEmail?.available()) {
			result = await this.sendRegisteredReminder(attempt, this.reminderEmail);
		} else if (this.emailClient) {
			result = await this.emailClient.send({ recipientUserId: attempt.recipientUserId, message: attempt.message,
				...((managed || isVerificationDeadlineNotice(attempt.type)) && { idempotencyKey:'notification-email:'+attempt.notificationId }) });
		}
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
		if (item.targetType === 'activity' && isVerificationDeadlineNotice(item.type)) {
			const available = role === 'manager' && item.targetId === item.activityId &&
				await this.store.resolveVerificationActivity?.(recipientUserId, item.targetId) === true;
			return { available, href: available ? `/manager/attendance-result/activities/${encodeURIComponent(item.targetId)}` : null };
		}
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
		const [kept] = await this.applyPreferences([input]);
		return kept ? this.store.queue(kept) : false;
	}

	async queueMany(inputs: QueueNotificationInput[]): Promise<number> {
		const unique = new Map<string, QueueNotificationInput>();
		for (const input of inputs) unique.set(`${input.recipientUserId}\u0000${input.eventKey}`, input);
		return this.store.queueMany(await this.applyPreferences([...unique.values()]));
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
