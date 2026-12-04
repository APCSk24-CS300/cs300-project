import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NotificationDetail } from './NotificationDetail';
import type { NotificationItem } from './types';
import { expectNoA11yViolations } from '../../../tests/test-utils';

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

	it('allows retry when email delivery is pending', () => {
		render(<NotificationDetail item={{ ...item, delivery: { ...item.delivery!, status: 'pending', attemptCount: 0 } }} onChanged={vi.fn()} />);
		expect(screen.getByRole('button', { name: 'Retry email delivery' })).not.toBeDisabled();
	});

	it('hides retry when email delivery is already sent', () => {
		render(<NotificationDetail item={{ ...item, delivery: { ...item.delivery!, status: 'sent', sentAt: '2026-12-03T10:00:00+07:00' } }} onChanged={vi.fn()} />);
		expect(screen.queryByRole('button', { name: 'Retry email delivery' })).toBeNull();
	});

	it('has no serious or critical accessibility violations', async () => {
		const { container } = render(<NotificationDetail item={item} onChanged={vi.fn()} />);
		await expectNoA11yViolations(container);
	});
});

import { beforeEach } from 'vitest';
import { NotificationPanel } from './NotificationPanel';
import { notificationService } from './notification.service';
import { fireEvent, waitFor } from '@testing-library/react';
import { render, screen } from '@testing-library/react';

vi.mock('./notification.service', () => ({
	notificationService: { list: vi.fn(), markRead: vi.fn(), unreadCount: vi.fn() }
}));

const page = {
	items: [{
		notificationId: '101', recipientUserId: 'STUDENT-1', activityId: 'ACT-1',
		announcementId: null, appealId: null, targetType: 'activity' as const,
		targetId: 'ACT-1', type: 'activity_changed', message: 'Activity time changed',
		createdAt: '2026-12-03T09:00:00+07:00', readAt: null, delivery: null
	}],
	pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 }, unreadCount: 1
};

describe('NotificationPanel', () => {
	beforeEach(() => vi.clearAllMocks());

	it('shows a loading state while the inbox request is pending', () => {
		vi.mocked(notificationService.list).mockReturnValue(new Promise(() => {}));
		render(<NotificationPanel />);
		expect(screen.getByText('Loading notifications')).toBeTruthy();
	});

	it('shows an empty state when there are no notifications', async () => {
		vi.mocked(notificationService.list).mockResolvedValue({ ...page, items: [], unreadCount: 0 });
		render(<NotificationPanel />);
		expect(await screen.findByText('No notifications')).toBeTruthy();
	});

	it('shows inbox items and marks an opened item read', async () => {
		vi.mocked(notificationService.list).mockResolvedValueOnce(page).mockResolvedValueOnce({ ...page, items: [{ ...page.items[0]!, readAt: '2026-12-03T09:01:00+07:00' }], unreadCount: 0 });
		vi.mocked(notificationService.markRead).mockResolvedValue({ ...page.items[0]!, readAt: '2026-12-03T09:01:00+07:00' });
		render(<NotificationPanel />);
		fireEvent.click(await screen.findByRole('button', { name: /Activity time changed/ }));
		await waitFor(() => expect(notificationService.markRead).toHaveBeenCalledWith('101'));
		expect(await screen.findByText(/Read/)).toBeTruthy();
	});
});
