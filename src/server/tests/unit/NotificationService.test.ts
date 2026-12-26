import test from 'node:test';
import assert from 'node:assert/strict';
import { NotificationService } from '../../src/services/NotificationService.ts';
import { NotificationFakeStore, NotificationPreferenceFakeStore } from '../helpers/notificationFakes.ts';
import { RegisteredReminderEmailClient } from '../../src/clients/RegisteredReminderEmailClient.ts';

test('notification list is owner scoped and mark-read is idempotent', async () => {
	const store = new NotificationFakeStore();
	await store.queue({
		recipientUserId: 'STUDENT-1',
		eventKey: 'registration_confirmed:ACT-1:STUDENT-1',
		activityId: 'ACT-1',
		targetType: 'registration',
		targetId: 'ACT-1',
		type: 'registration_confirmed',
		message: 'Registration confirmed'
	});
	await store.queue({
		recipientUserId: 'STUDENT-2',
		eventKey: 'registration_confirmed:ACT-1:STUDENT-2',
		activityId: 'ACT-1',
		targetType: 'registration',
		targetId: 'ACT-1',
		type: 'registration_confirmed',
		message: 'Registration confirmed'
	});

	const service = new NotificationService(store);
	const first = await service.list('STUDENT-1', 1, 20, false);
	assert.equal(first.items.length, 1);
	assert.equal(first.items[0]?.recipientUserId, 'STUDENT-1');
	assert.equal(first.unreadCount, 1);

	const read1 = await service.markRead('STUDENT-1', first.items[0]!.notificationId);
	const read2 = await service.markRead('STUDENT-1', first.items[0]!.notificationId);
	assert.equal('kind' in read1, false);
	assert.equal('kind' in read2, false);
	assert.equal(await service.unreadCount('STUDENT-1'), 0);
});

test('queue is deduplicated by recipient and event key', async () => {
	const store = new NotificationFakeStore();
	const service = new NotificationService(store);
	const input = {
		recipientUserId: 'STUDENT-1',
		eventKey: 'waitlist_promoted:ACT-1:STUDENT-1',
		activityId: 'ACT-1',
		targetType: 'waiting_list' as const,
		targetId: 'ACT-1',
		type: 'waitlist_promoted',
		message: 'Waitlist promoted'
	};
	assert.equal(await service.queue(input), true);
	assert.equal(await service.queue(input), false);
	assert.equal(store.items.length, 1);
});

test('marking or retrying another recipient notification is denied', async () => {
	const store = new NotificationFakeStore();
	await store.queue({
		recipientUserId: 'STUDENT-1',
		eventKey: 'request:APPEAL-1:STUDENT-1',
		targetType: 'appeal',
		targetId: 'APPEAL-1',
		type: 'request_decision',
		message: 'Request decision'
	});
	const service = new NotificationService(store);
	assert.deepEqual(await service.markRead('STUDENT-2', '1'), { kind: 'not_found' });
	assert.deepEqual(await service.retryEmail('STUDENT-2', '1'), { kind: 'not_found' });
});

test('a 1,000-recipient wave creates distinct in-app records without cross-recipient leakage', async () => {
	const store = new NotificationFakeStore();
	const service = new NotificationService(store);
	const recipients = Array.from({ length: 1000 }, (_, index) => `STUDENT-${index + 1}`);
	const inputs = recipients.map(recipientUserId => ({
		recipientUserId,
		eventKey: `activity_announcement:ACT-WAVE:${recipientUserId}`,
		activityId: 'ACT-WAVE',
		targetType: 'announcement' as const,
		targetId: 'ACT-WAVE',
		type: 'activity_announcement',
		message: 'Wave notification'
	}));
	assert.equal(await service.queueMany(inputs), 1000);
	assert.equal(store.items.length, 1000);
	assert.equal(await service.unreadCount('STUDENT-1'), 1);
	assert.equal(await service.unreadCount('STUDENT-1000'), 1);
	assert.equal(await service.unreadCount('OUTSIDE-WAVE'), 0);
});

test('email delivery exhausts after three retry attempts', async () => {
	const store = new NotificationFakeStore();
	await store.queue({
		recipientUserId: 'STUDENT-1',
		eventKey: 'activity_announcement:ACT-1:STUDENT-1',
		activityId: 'ACT-1',
		targetType: 'announcement',
		targetId: 'ACT-1',
		type: 'activity_announcement',
		message: 'Retry test'
	});
	const service = new NotificationService(store);
	await service.retryEmail('STUDENT-1', '1');
	await service.retryEmail('STUDENT-1', '1');
	const exhausted = await service.retryEmail('STUDENT-1', '1');
	assert.equal('kind' in exhausted ? exhausted.kind : exhausted.status, 'exhausted');
	assert.equal('kind' in exhausted ? 0 : exhausted.attemptCount, 3);
});

test('request and participation verification events queue for the intended actor', async () => {
	const store = new NotificationFakeStore();
	const service = new NotificationService(store);
	assert.equal(await service.queueRequestEvent({
		recipientUserId: 'STUDENT-1',
		requestId: 'APPEAL-1',
		eventKey: 'request_decision:APPEAL-1:STUDENT-1',
		type: 'request_decision',
		message: 'Your request was decided'
	}), true);
	assert.equal(await service.queueVerificationEvent({
		managerUserId: 'MANAGER-1',
		verificationId: 'PART-1',
		eventKey: 'participation_verification_overdue:PART-1:MANAGER-1',
		overdue: true,
		message: 'Participation verification is overdue'
	}), true);
	assert.equal(store.items.length, 2);
	assert.equal(await service.resolveTarget('STUDENT-1', 'request', 'APPEAL-1'), true);
	assert.equal(await service.resolveTarget('MANAGER-1', 'participation_verification', 'PART-1'), true);
});

test('queueMany deduplicates repeated recipient and event pairs before persistence', async () => {
	const store = new NotificationFakeStore();
	const service = new NotificationService(store);
	const notification = {
		recipientUserId: 'STUDENT-1',
		eventKey: 'activity_changed:ACT-1:STUDENT-1',
		activityId: 'ACT-1',
		targetType: 'activity' as const,
		targetId: 'ACT-1',
		type: 'activity_changed',
		message: 'Activity changed'
	};
	assert.equal(await service.queueMany([notification, notification]), 1);
	assert.equal(store.items.length, 1);
});

test('pending email intents are dispatched independently and retain attempt audit data', async () => {
	const store = new NotificationFakeStore();
	await store.queue({ recipientUserId: 'STUDENT-1', eventKey: 'activity_changed:ACT-1:STUDENT-1', activityId: 'ACT-1', targetType: 'activity', targetId: 'ACT-1', type: 'activity_changed', message: 'Activity changed' });
	let sent = 0;
	const service = new NotificationService(store, { send: async () => { sent++; return { sent: true }; } });
	assert.equal(await service.processPendingEmailDeliveries(), 1);
	assert.equal(sent, 1);
	assert.equal(store.items[0]?.delivery?.status, 'sent');
	assert.equal(store.items[0]?.delivery?.attemptCount, 1);
	assert.ok(store.items[0]?.delivery?.lastAttemptAt);
	assert.equal(await service.processPendingEmailDeliveries(), 0);
});

test('concurrent manual retries claim one delivery attempt and send only one email', async () => {
	const store = new NotificationFakeStore();
	await store.queue({ recipientUserId: 'STUDENT-1', eventKey: 'activity_changed:ACT-1:STUDENT-1', activityId: 'ACT-1', targetType: 'activity', targetId: 'ACT-1', type: 'activity_changed', message: 'Activity changed' });
	let sendCount = 0;
	let release!: () => void;
	const waiting = new Promise<void>(resolve => { release = resolve; });
	const service = new NotificationService(store, { send: async () => { sendCount++; await waiting; return { sent: true }; } });
	const first = service.retryEmail('STUDENT-1', '1');
	while (sendCount === 0) await new Promise(resolve => setTimeout(resolve, 0));
	assert.deepEqual(await service.retryEmail('STUDENT-1', '1'), { kind: 'delivery_in_progress' });
	release();
	const completed = await first;
	assert.equal('kind' in completed, false);
	assert.equal(sendCount, 1);
	assert.equal(store.items[0]?.delivery?.attemptCount, 1);
});

test('three-day reminder event keys deduplicate repeated sweeps', async () => {
	const store = new NotificationFakeStore();
	store.dueReminderInputs = [{
		recipientUserId: 'STUDENT-1', eventKey: 'activity_reminder:ACT-1:STUDENT-1', activityId: 'ACT-1',
		targetType: 'activity', targetId: 'ACT-1', type: 'activity_reminder', message: 'Reminder: Activity starts within 72 hours.'
	}];
	const service = new NotificationService(store);
	const now = new Date('2026-12-05T00:00:00.000Z');
	assert.equal(await service.queueDueActivityReminders(now), 1);
	assert.equal(await service.queueDueActivityReminders(now), 0);
	assert.equal(store.items.length, 1);
});

test('the worker sends a registration confirmation through Resend and honors a later email opt-out', async t => {
	t.mock.method(RegisteredReminderEmailClient.prototype, 'available', () => true);
	const client = new RegisteredReminderEmailClient();
	const confirmedEmail = t.mock.method(client, 'sendConfirmation', async () => ({ sent: true }));
	class RegistrationStore extends NotificationFakeStore {
		async getRegistrationConfirmationRecipient(_notificationId: string, recipientUserId: string) {
			return { email: `${recipientUserId}@example.test`, title: 'Campus volunteering', queuedAt: new Date() };
		}
	}
	const store = new RegistrationStore();
	const preferences = new NotificationPreferenceFakeStore();
	const service = new NotificationService(store, undefined, preferences, undefined, client);
	for (const userId of ['STUDENT-1', 'STUDENT-2']) {
		await store.queue({
			recipientUserId: userId, eventKey: `registration_confirmed:ACT-1:${userId}`,
			type: 'registration_confirmed', message: 'Your activity registration is confirmed.'
		});
	}
	await service.updatePreferences('STUDENT-2', { matrix: { registration_result: { email: false } } });

	assert.equal(await service.processPendingEmailDeliveries(), 2);
	assert.equal(confirmedEmail.mock.callCount(), 1);
	assert.equal(confirmedEmail.mock.calls[0]?.arguments[1]?.email, 'STUDENT-1@example.test');
	assert.equal(store.items[0]?.delivery?.status, 'sent');
	assert.equal(store.items[1]?.delivery?.lastError, 'Registration or confirmation preference no longer eligible');
});
