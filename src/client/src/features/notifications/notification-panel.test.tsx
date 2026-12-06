import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NotificationPanel } from './NotificationPanel';
import { notificationService } from './notification.service';

vi.mock('./notification.service', () => ({
	notificationService: { list: vi.fn(), markRead: vi.fn(), unreadCount: vi.fn(), resolveTarget: vi.fn().mockResolvedValue({ available: false, href: null }) }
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
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(notificationService.resolveTarget).mockResolvedValue({ available: false, href: null });
	});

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

	it('shows a readable error and recovers when the inbox request is retried', async () => {
		vi.mocked(notificationService.list)
			.mockRejectedValueOnce(new Error('network unavailable'))
			.mockResolvedValueOnce(page);
		render(<NotificationPanel />);

		expect(await screen.findByText('Notifications could not be loaded')).toBeTruthy();
		expect(screen.getByText('The service is unavailable. Please try again.')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
		expect(await screen.findByText('Activity time changed')).toBeTruthy();
	});

	it('shows inbox items and marks an opened item read', async () => {
		vi.mocked(notificationService.list).mockResolvedValueOnce(page).mockResolvedValueOnce({
			...page, items: [{ ...page.items[0]!, readAt: '2026-12-03T09:01:00+07:00' }], unreadCount: 0
		});
		vi.mocked(notificationService.markRead).mockResolvedValue({ ...page.items[0]!, readAt: '2026-12-03T09:01:00+07:00' });
		render(<NotificationPanel />);
		fireEvent.click(await screen.findByRole('button', { name: /Activity time changed/ }));
		await waitFor(() => expect(notificationService.markRead).toHaveBeenCalledWith('101'));
		expect(await screen.findByText(/Read/)).toBeTruthy();
	});
});
