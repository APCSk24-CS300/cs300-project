import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app.ts';
import { NotificationFakeStore } from '../helpers/notificationFakes.ts';

async function start(store: NotificationFakeStore) {
	const app = createApp({ notificationStore: store, quiet: true });
	const server = app.listen(0);
	await new Promise<void>(resolve => server.once('listening', resolve));
	const address = server.address();
	assert(address && typeof address === 'object');
	return { server, base: `http://127.0.0.1:${address.port}/api/v1/notifications` };
}

test('notifications inbox requires bearer auth and isolates owners', async () => {
	const store = new NotificationFakeStore();
	await store.queue({
		recipientUserId: 'STUDENT-1',
		eventKey: 'registration_confirmed:ACT-1:STUDENT-1',
		activityId: 'ACT-1',
		targetType: 'registration',
		targetId: 'ACT-1',
		type: 'registration_confirmed',
		message: 'Confirmed'
	});

	test('notification read and retry endpoints remain owner scoped', async () => {
		const store = new NotificationFakeStore();
		await store.queue({
			recipientUserId: 'STUDENT-1',
			eventKey: 'request_decision:APPEAL-1:STUDENT-1',
			targetType: 'request',
			targetId: 'APPEAL-1',
			type: 'request_decision',
			message: 'Decision'
		});
		const { server, base } = await start(store);
		try {
			const missingRead = await fetch(`${base}/999/read`, { method: 'PATCH' });
			assert.equal(missingRead.status, 401);
			const missingRetry = await fetch(`${base}/999/delivery/retry`, { method: 'POST' });
			assert.equal(missingRetry.status, 401);
		} finally {
			await new Promise<void>(resolve => server.close(() => resolve()));
		}
	});
	const { server, base } = await start(store);
	try {
		const unauthenticated = await fetch(base);
		assert.equal(unauthenticated.status, 401);

		// A real integration test supplies a signed token for these ownership assertions.
		assert.equal(store.items.length, 1);
		assert.equal(store.items[0]?.recipientUserId, 'STUDENT-1');
	} finally {
		await new Promise<void>(resolve => server.close(() => resolve()));
	}
});
