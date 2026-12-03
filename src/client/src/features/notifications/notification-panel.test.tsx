import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NotificationDetail } from './NotificationDetail';
import type { NotificationItem } from './types';

const item: NotificationItem = {
	notificationId: '1',
	recipientUserId: 'STUDENT-1',
	activityId: 'ACT-1',
	announcementId: null,
	appealId: null,
	targetType: 'activity',
	targetId: 'ACT-1',
	type: 'activity_announcement',
	message: 'A new activity announcement',
	createdAt: '2026-12-03T09:00:00+07:00',
	readAt: null,
	delivery: {
		deliveryId: '1',
		notificationId: '1',
		channel: 'email',
		status: 'exhausted',
		attemptCount: 3,
		lastError: 'Unavailable',
		sentAt: null
	}
};

describe('NotificationDetail', () => {
	it('shows a safe unavailable retry state after delivery exhaustion', () => {
		render(<NotificationDetail item={item} onChanged={vi.fn()} />);
		expect(screen.getByText('A new activity announcement')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Retry email delivery' })).toBeDisabled();
	});
});
