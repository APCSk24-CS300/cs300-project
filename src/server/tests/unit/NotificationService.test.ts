import test from 'node:test';
import assert from 'node:assert/strict';
import { NotificationService } from '../../src/services/NotificationService.ts';
import { NotificationFakeStore } from '../helpers/notificationFakes.ts';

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
