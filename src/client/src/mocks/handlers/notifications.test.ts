import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { readDb } from '@/mocks/db/store';
import { issueToken } from '@/mocks/utils/token';
import { notificationHandlers } from './notifications';

const server = setupServer(...notificationHandlers);
const BASE = 'http://localhost:8080/api/v1';
const STUDENT = 'student1@example.invalid';
const tokenFor = () => issueToken(readDb().users.find(user => user.email === STUDENT)!).token;
async function call(path: string, method = 'GET', body?: unknown) {
	return fetch(`${BASE}${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${tokenFor()}`,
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
		expect(body.data.items).toHaveLength(2);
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
});
