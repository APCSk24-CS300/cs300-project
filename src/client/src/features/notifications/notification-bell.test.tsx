import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NotificationBell } from './NotificationBell';
import { NotificationsProvider } from './NotificationsProvider';
import { notificationService } from './notification.service';
import type { NotificationItem } from './types';

vi.mock('../notification-settings/preferences.service', () => ({
	notificationPreferencesService: { get: vi.fn().mockResolvedValue({ matrix: {}, markReadOnOpen: true }), update: vi.fn() }
}));

vi.mock('./notification.service', () => ({
	notificationService: { list: vi.fn(), markRead: vi.fn(), unreadCount: vi.fn(), resolveTarget: vi.fn(), retryDelivery: vi.fn() }
}));

function item(id: string, over: Partial<NotificationItem> = {}): NotificationItem {
	return {
		notificationId: id, recipientUserId: 'S', activityId: null, announcementId: null, appealId: null, targetType: null, targetId: null,
		type: 'registration_confirmed', message: `Message ${id}`, createdAt: new Date().toISOString(), readAt: null, delivery: null, ...over
	};
}

const pageOf = (items: NotificationItem[], unreadCount = items.filter(value => value.readAt === null).length) => ({
	items, pagination: { page: 1, limit: 20, totalItems: items.length, totalPages: 1 }, unreadCount
});

function renderBell() {
	return render(<NotificationsProvider enabled><NotificationBell /></NotificationsProvider>);
}

describe('NotificationBell', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		const { notificationPreferencesService } = await import('../notification-settings/preferences.service');
		vi.mocked(notificationPreferencesService.get).mockResolvedValue({ matrix: {} as never, markReadOnOpen: true });
	});

	it('shows the unread count, capped at 9+', async () => {
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([item('1')], 12));
		renderBell();
		const bell = await screen.findByRole('button', { name: 'Notifications, 12 unread' });
		expect(bell).toHaveAttribute('aria-expanded', 'false');
		expect(bell.textContent).toContain('9+');
	});

	it('hides the badge when nothing is unread', async () => {
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([item('1', { readAt: '2026-01-01T00:00:00Z' })], 0));
		renderBell();
		const bell = await screen.findByRole('button', { name: 'Notifications, 0 unread' });
		expect(bell.textContent).toBe('');
	});

	it('renders nothing for a role without notifications', () => {
		render(<NotificationsProvider enabled={false}><NotificationBell /></NotificationsProvider>);
		expect(screen.queryByRole('button')).toBeNull();
		expect(notificationService.list).not.toHaveBeenCalled();
	});

	it('opens a panel of the latest five, closes on Escape and returns focus', async () => {
		vi.mocked(notificationService.list).mockResolvedValue(pageOf(Array.from({ length: 7 }, (_, index) => item(String(index + 1)))));
		renderBell();
		const bell = await screen.findByRole('button', { name: /Notifications, 7 unread/ });
		fireEvent.click(bell);
		expect(bell).toHaveAttribute('aria-expanded', 'true');
		const dialog = screen.getByRole('dialog', { name: 'Notifications' });
		expect(dialog.querySelectorAll('li a')).toHaveLength(5);
		expect(screen.getByRole('link', { name: 'View all notifications' })).toHaveAttribute('href', '/notifications');
		fireEvent.keyDown(document, { key: 'Escape' });
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(document.activeElement).toBe(bell);
	});

	it('closes on an outside click and filters the Unread tab', async () => {
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([item('1'), item('2', { readAt: '2026-01-01T00:00:00Z' })]));
		renderBell();
		fireEvent.click(await screen.findByRole('button', { name: /Notifications, 1 unread/ }));
		fireEvent.click(screen.getByRole('tab', { name: 'Unread (1)' }));
		expect(screen.getByText('Message 1')).toBeInTheDocument();
		expect(screen.queryByText('Message 2')).not.toBeInTheDocument();
		fireEvent.pointerDown(document.body);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('marks a row read when it is opened and updates the badge', async () => {
		const unread = item('1');
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([unread]));
		vi.mocked(notificationService.markRead).mockResolvedValue({ ...unread, readAt: new Date().toISOString() });
		renderBell();
		fireEvent.click(await screen.findByRole('button', { name: /Notifications, 1 unread/ }));
		const row = screen.getByRole('link', { name: /Registration confirmed/ });
		expect(row).toHaveAttribute('href', '/notifications?id=1');
		fireEvent.click(row);
		await waitFor(() => expect(notificationService.markRead).toHaveBeenCalledWith('1'));
		expect(await screen.findByRole('button', { name: 'Notifications, 0 unread' })).toBeInTheDocument();
	});

	it('toasts a new confirmed registration found by a later poll', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			vi.mocked(notificationService.list)
				.mockResolvedValueOnce(pageOf([item('1', { readAt: '2026-01-01T00:00:00Z' })], 0))
				.mockResolvedValue(pageOf([item('2', { message: 'Fresh news' }), item('1', { readAt: '2026-01-01T00:00:00Z' })], 1));
			renderBell();
			await screen.findByRole('button', { name: 'Notifications, 0 unread' });
			await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
			const toast = await screen.findByRole('status');
			expect(toast.textContent).toContain('Fresh news');
			expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/notifications?id=2');
			fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
			expect(screen.queryByRole('status')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});
});
