import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { readDb } from '@/mocks/db/store';
import { issueToken } from '@/mocks/utils/token';
import { notificationHandlers } from './notifications';

const server = setupServer(...notificationHandlers);
const BASE = 'http://localhost:8080/api/v1';
const STUDENT = 'student1@example.invalid';
const tokenFor = (email: string) => issueToken(readDb().users.find(user => user.email === email)!).token;
async function call(path: string, method = 'GET', body?: unknown, email: string | null = STUDENT) {
	return fetch(`${BASE}${path}`, {
		method,
		headers: {
			...(email ? { Authorization: `Bearer ${tokenFor(email)}` } : {}),
			...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
		},
		body: body !== undefined ? JSON.stringify(body) : undefined
	});
}

describe('UC-17 notification handlers', () => {
	beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
	afterEach(() => server.resetHandlers());
	afterAll(() => server.close());

	it('lists notifications and unread count', async () => {
		const list = await call('/notifications?page=1&limit=20');
		expect(list.status).toBe(200);
		const body = await list.json();
		expect(body.data.items).toHaveLength(3);
		expect(body.data.unreadCount).toBe(1);

		const count = await call('/notifications/unread-count');
		expect(count.status).toBe(200);
		expect((await count.json()).data.unreadCount).toBe(1);
	});

	it('marks an owned notification read and reports missing ids', async () => {
		const read = await call('/notifications/1/read', 'PATCH', {});
		expect(read.status).toBe(200);
		expect((await read.json()).data.readAt).not.toBeNull();

		const missing = await call('/notifications/999/read', 'PATCH', {});
		expect(missing.status).toBe(404);
	});

	it('rejects retry for an already sent notification', async () => {
		const response = await call('/notifications/2/delivery/retry', 'POST', {});
		expect(response.status).toBe(409);
	});

	it('isolates list, count, read, retry and target resolution by authenticated recipient', async () => {
		const managerList = await call('/notifications', 'GET', undefined, 'manager1@example.invalid');
		expect(managerList.status).toBe(200);
		expect((await managerList.json()).data.items).toHaveLength(0);
		expect((await call('/notifications/unread-count', 'GET', undefined, 'manager1@example.invalid')).status).toBe(200);
		expect((await call('/notifications/1/read', 'PATCH', {}, 'manager1@example.invalid')).status).toBe(404);
		expect((await call('/notifications/1/delivery/retry', 'POST', {}, 'manager1@example.invalid')).status).toBe(404);
		expect((await call('/notifications/1/target', 'GET', undefined, 'manager1@example.invalid')).status).toBe(404);
		expect((await call('/notifications', 'GET', undefined, 'admin@example.invalid')).status).toBe(403);
		expect((await call('/notifications', 'GET', undefined, null)).status).toBe(401);
	});

	it('resolves a valid target and returns a safe unavailable state for unsupported context', async () => {
		const response = await call('/notifications/1/target');
		expect(response.status).toBe(200);
		expect((await response.json()).data).toEqual({ available: true, href: '/student/activities/ACT001' });
		const unavailable = await call('/notifications/3/target');
		expect(unavailable.status).toBe(200);
		expect((await unavailable.json()).data).toEqual({ available: false, href: null });
	});
});
