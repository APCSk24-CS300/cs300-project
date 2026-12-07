import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import type { AIRole } from '../../src/types/AIIdentity.ts';
import { NotificationFakeStore, NotificationPreferenceFakeStore } from '../helpers/notificationFakes.ts';
import { NotificationService } from '../../src/services/NotificationService.ts';

process.env.JWT_SECRET ??= 'notification-integration-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { default: config } = await import('../../src/config/config.ts');

async function start(store: NotificationFakeStore, roleByUser: Record<string, AIRole[]> = {}) {
	const identityStore = {
		getRoles: async (userId: string) => roleByUser[userId] ?? [],
		getFacultyId: async () => null,
		hasPermission: async () => false
	};
	const app = createApp({ notificationStore: store, identityStore, quiet: true });
	const server = app.listen(0);
	await new Promise<void>(resolve => server.once('listening', resolve));
	const address = server.address();
	assert(address && typeof address === 'object');
	return { server, base: `http://127.0.0.1:${address.port}/api/v1/notifications` };
}

function auth(userId: string) {
	return { Authorization: `Bearer ${jwt.sign({ sub: userId }, config.jwt.secret)}` };
}

test('notifications inbox requires bearer auth and isolates owners', async () => {
	const store = new NotificationFakeStore();
	await store.queue({
		recipientUserId: 'STUDENT-1', eventKey: 'registration_confirmed:ACT-1:STUDENT-1',
		activityId: 'ACT-1', targetType: 'registration', targetId: 'ACT-1',
		type: 'registration_confirmed', message: 'Confirmed'
	});
	const { server, base } = await start(store);
	try {
		assert.equal((await fetch(base)).status, 401);
		assert.equal((await fetch(`${base}/999/read`, { method: 'PATCH' })).status, 401);
		assert.equal((await fetch(`${base}/999/delivery/retry`, { method: 'POST' })).status, 401);
		assert.equal(store.items.length, 1);
		assert.equal(store.items[0]?.recipientUserId, 'STUDENT-1');
	} finally {
		await new Promise<void>(resolve => server.close(() => resolve()));
	}
});

test('populated and empty inbox responses include the pagination used by the real UI', async () => {
	const store = new NotificationFakeStore();
	for (let i = 1; i <= 3; i++) {
		await store.queue({ recipientUserId: 'STUDENT', eventKey: `test:${i}`, type: 'activity_changed', message: `Update ${i}` });
	}
	const { server, base } = await start(store, { STUDENT: ['student'], OTHER: ['student'] });
	try {
		const populated = await fetch(`${base}?page=2&limit=2`, { headers: auth('STUDENT') });
		assert.equal(populated.status, 200);
		const data = (await populated.json()).payload.data;
		assert.equal(data.items.length, 1);
		assert.deepEqual(data.pagination, { page: 2, limit: 2, totalItems: 3, totalPages: 2 });
		assert.equal(data.unreadCount, 3);
		const empty = (await (await fetch(base, { headers: auth('OTHER') })).json()).payload.data;
		assert.deepEqual(empty.pagination, { page: 1, limit: 20, totalItems: 0, totalPages: 1 });
		assert.deepEqual(empty.items, []);
	} finally {
		await new Promise<void>(resolve => server.close(() => resolve()));
	}
});

test('notification endpoints allow active Students and Managers but deny Administrators and roleless users', async () => {
	const { server, base } = await start(new NotificationFakeStore(), {
		STUDENT: ['student'], MANAGER: ['manager'], ADMIN: ['administrator']
	});
	const requests: { path: string; method?: string }[] = [
		{ path: '' },
		{ path: '/unread-count' },
		{ path: '/1/read', method: 'PATCH' },
		{ path: '/1/target' },
		{ path: '/1/delivery/retry', method: 'POST' }
	];
	try {
		for (const request of requests) {
			const call = async (userId: string) => fetch(`${base}${request.path}`, {
				method: request.method,
				headers: auth(userId)
			});
			assert.notEqual((await call('STUDENT')).status, 403, `${request.method ?? 'GET'} ${request.path} allows Students`);
			assert.notEqual((await call('MANAGER')).status, 403, `${request.method ?? 'GET'} ${request.path} allows Managers`);
			assert.equal((await call('ADMIN')).status, 403, `${request.method ?? 'GET'} ${request.path} denies Administrators`);
			assert.equal((await call('DISABLED')).status, 403, `${request.method ?? 'GET'} ${request.path} denies roleless users`);
		}
	} finally {
		await new Promise<void>(resolve => server.close(() => resolve()));
	}
});

test('target resolution is owner-scoped and returns no path for a stale target', async () => {
	const store = new NotificationFakeStore();
	await store.queue({ recipientUserId: 'STUDENT', eventKey: 'activity_changed:ACT-1:STUDENT', activityId: 'ACT-1', targetType: 'activity', targetId: 'ACT-1', type: 'activity_changed', message: 'Activity changed' });
	const { server, base } = await start(store, { STUDENT: ['student'], MANAGER: ['manager'] });
	try {
		const response = await fetch(`${base}/1/target`, { headers: auth('STUDENT') });
		assert.equal(response.status, 200);
		assert.deepEqual((await response.json()).payload.data, { available: true, href: '/student/activities/ACT-1' });
		assert.equal((await fetch(`${base}/1/target`, { headers: auth('MANAGER') })).status, 404);
		await store.queue({ recipientUserId: 'STUDENT', eventKey: 'activity_changed:MISSING:STUDENT', targetType: 'activity', targetId: 'MISSING', type: 'activity_changed', message: 'Stale activity' });
		store.missingTargets.add('MISSING');
		const unavailable = await fetch(`${base}/2/target`, { headers: auth('STUDENT') });
		assert.deepEqual((await unavailable.json()).payload.data, { available: false, href: null });
	} finally {
		await new Promise<void>(resolve => server.close(() => resolve()));
	}
});

test('read, retry, and target resolution remain owner scoped and idempotent', async () => {
	const store = new NotificationFakeStore();
	await store.queue({ recipientUserId: 'STUDENT-1', eventKey: 'request_decision:APPEAL-1:STUDENT-1', targetType: 'request', targetId: 'APPEAL-1', type: 'request_decision', message: 'Decision' });
	const service = new NotificationService(store);
	assert.equal(await service.resolveTarget('STUDENT-1', 'request', 'APPEAL-1'), true);
	assert.equal(await service.resolveTarget('STUDENT-2', 'request', 'APPEAL-1'), false);
	assert.equal(await service.resolveTarget('STUDENT-1', 'request', 'MISSING'), false);
	const firstRead = await service.markRead('STUDENT-1', '1');
	const readAt = 'kind' in firstRead ? null : firstRead.readAt;
	const secondRead = await service.markRead('STUDENT-1', '1');
	assert.equal('kind' in secondRead ? null : secondRead.readAt, readAt);
	assert.deepEqual(await service.markRead('STUDENT-2', '1'), { kind: 'not_found' });
	assert.deepEqual(await service.retryEmail('STUDENT-2', '1'), { kind: 'not_found' });
});

test('OpenAPI contract declares all notification operations and response schemas', async () => {
	const contract = parse(await readFile(new URL('../../../../docs/api/openapi.yaml', import.meta.url), 'utf8')) as {
		paths: Record<string, Record<string, { responses?: Record<string, unknown> }>>;
		components?: { schemas?: Record<string, unknown> };
	};
	for (const [path, method] of [
		['/notifications', 'get'], ['/notifications/unread-count', 'get'],
		['/notifications/{notificationId}/read', 'patch'], ['/notifications/{notificationId}/target', 'get'],
		['/notifications/{notificationId}/delivery/retry', 'post']
	]) {
		assert.ok(contract.paths[path]?.[method], `Missing ${method.toUpperCase()} ${path}`);
		assert.ok(contract.paths[path]?.[method]?.responses?.['200'], `Missing success response for ${path}`);
	}
	assert.ok(contract.components?.schemas?.Notification);
	assert.ok(contract.components?.schemas?.NotificationDelivery);
	assert.ok(contract.components?.schemas?.NotificationTargetResponse);
	const delivery = contract.components?.schemas?.NotificationDelivery as { properties?: Record<string, unknown> };
	assert.ok(delivery.properties?.lastAttemptAt);
});

test('1,000-recipient notification wave is deduplicated and isolated', async () => {
	const store = new NotificationFakeStore();
	const inputs = Array.from({ length: 1000 }, (_, index) => ({
		recipientUserId: `STUDENT-${index}`, eventKey: `activity_changed:ACT-1:STUDENT-${index}`,
		activityId: 'ACT-1', targetType: 'activity' as const, targetId: 'ACT-1',
		type: 'activity_changed', message: 'Activity changed'
	}));
	const service = new NotificationService(store);
	assert.equal(await service.queueMany([...inputs, ...inputs]), 1000);
	assert.equal(store.items.length, 1000);
	assert.equal((await service.list('STUDENT-999', 1, 20, false)).items.length, 1);
	assert.equal((await service.list('STUDENT-1000', 1, 20, false)).items.length, 0);
});

test('GET and PATCH /notifications/preferences: defaults, partial save, locked cells refused', async () => {
	const store = new NotificationFakeStore();
	const preferences = new NotificationPreferenceFakeStore();
	const identityStore = { getRoles: async () => ['student'] as AIRole[], getFacultyId: async () => null, hasPermission: async () => false };
	const app = createApp({ notificationStore: store, notificationPreferenceStore: preferences, identityStore, quiet: true });
	const server = app.listen(0);
	await new Promise<void>(resolve => server.once('listening', resolve));
	const address = server.address();
	assert(address && typeof address === 'object');
	const base = `http://127.0.0.1:${address.port}/api/v1/notifications/preferences`;
	const json = { ...auth('STUDENT'), 'Content-Type': 'application/json' };
	try {
		assert.equal((await fetch(base)).status, 401);
		const first = (await (await fetch(base, { headers: auth('STUDENT') })).json()).payload.data;
		assert.equal(first.markReadOnOpen, true);
		assert.deepEqual(first.matrix.activity_reminder, { inApp: true, email: false, push: true });

		const saved = await fetch(base, { method: 'PATCH', headers: json, body: JSON.stringify({ matrix: { activity_reminder: { email: true } }, markReadOnOpen: false }) });
		assert.equal(saved.status, 200);
		const after = (await (await fetch(base, { headers: auth('STUDENT') })).json()).payload.data;
		assert.deepEqual(after.matrix.activity_reminder, { inApp: true, email: true, push: true });
		assert.equal(after.markReadOnOpen, false);

		const locked = await fetch(base, { method: 'PATCH', headers: json, body: JSON.stringify({ matrix: { announcement: { inApp: false } } }) });
		assert.equal(locked.status, 400);
		assert.equal((await locked.json()).payload.data.code, 'LOCKED_PREFERENCE');
		assert.equal(preferences.saved.get('STUDENT')?.matrix.announcement.inApp, true);
		assert.equal((await fetch(base, { method: 'PATCH', headers: json, body: JSON.stringify({ matrix: { bogus: {} } }) })).status, 400);
		assert.equal((await fetch(base, { method: 'DELETE', headers: json })).status, 405);
	} finally {
		await new Promise<void>(resolve => server.close(() => resolve()));
	}
});
