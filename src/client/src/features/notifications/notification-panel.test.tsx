import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { mockRouter, setMockRoute } from '../../../tests/navigation-mock';
import { NotificationPanel } from './NotificationPanel';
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
		notificationId: id, recipientUserId: 'STUDENT-1', activityId: 'ACT-1', announcementId: null, appealId: null,
		targetType: 'activity', targetId: 'ACT-1', type: 'activity_schedule_changed', message: 'Activity time changed',
		createdAt: new Date().toISOString(), readAt: null, delivery: null, ...over
	};
}

function pageOf(items: NotificationItem[], extra: { totalPages?: number; page?: number; unreadCount?: number } = {}) {
	return {
		items,
		pagination: { page: extra.page ?? 1, limit: 20, totalItems: items.length, totalPages: extra.totalPages ?? 1 },
		unreadCount: extra.unreadCount ?? items.filter(value => value.readAt === null).length
	};
}

function renderPanel() {
	return render(<NotificationsProvider enabled={false}><NotificationPanel /></NotificationsProvider>);
}

describe('NotificationPanel', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		setMockRoute('/notifications');
		vi.mocked(notificationService.resolveTarget).mockResolvedValue({ available: false, href: null });
	});

	it('shows skeleton rows while the inbox request is pending', () => {
		vi.mocked(notificationService.list).mockReturnValue(new Promise(() => {}));
		renderPanel();
		expect(screen.getByRole('status', { name: 'Loading notifications' })).toBeTruthy();
	});

	it('shows the all-caught-up state with a way to browse activities', async () => {
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([]));
		renderPanel();
		expect(await screen.findByText("You're all caught up")).toBeTruthy();
		expect(screen.getByRole('link', { name: 'Browse activities' })).toHaveAttribute('href', '/student/activities');
	});

	it('shows a separate empty state when nothing is unread', async () => {
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([]));
		renderPanel();
		fireEvent.click(await screen.findByRole('switch', { name: 'Unread only' }));
		expect(await screen.findByText('No unread notifications')).toBeTruthy();
		expect(notificationService.list).toHaveBeenLastCalledWith(1, 20, true);
	});

	it('shows a readable error and recovers when the inbox request is retried', async () => {
		vi.mocked(notificationService.list)
			.mockRejectedValueOnce(new Error('network unavailable'))
			.mockResolvedValueOnce(pageOf([item('101')]));
		renderPanel();
		expect(await screen.findByText('Notifications could not be loaded')).toBeTruthy();
		expect(screen.getByText('The service is unavailable. Please try again.')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
		expect(await screen.findByText('Activity time changed')).toBeTruthy();
	});

	it('groups items by day', async () => {
		const old = item('3', { createdAt: '2020-01-02T08:00:00+07:00', readAt: '2020-01-02T09:00:00+07:00', message: 'Old news' });
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([item('1'), old]));
		renderPanel();
		expect(await screen.findByRole('heading', { name: 'Today' })).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Earlier' })).toBeTruthy();
		expect(screen.queryByRole('heading', { name: 'Yesterday' })).toBeNull();
	});

	it('puts the opened item in the URL so the link can be shared', async () => {
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([item('101')]));
		renderPanel();
		fireEvent.click(await screen.findByRole('button', { name: /Activity update/ }));
		expect(mockRouter.replace).toHaveBeenCalledWith('/notifications?id=101', { scroll: false });
	});

	it('opens the item named in the URL and marks it read once', async () => {
		setMockRoute('/notifications?id=7');
		const unread = item('7', { message: 'Your registration for the Research Bootcamp is confirmed.', type: 'registration_confirmed' });
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([unread]));
		vi.mocked(notificationService.markRead).mockResolvedValue({ ...unread, readAt: new Date().toISOString() });
		renderPanel();
		expect(await screen.findByRole('article', { name: 'Registration confirmed' })).toBeTruthy();
		await waitFor(() => expect(notificationService.markRead).toHaveBeenCalledTimes(1));
		expect(screen.getByRole('button', { name: /Registration confirmed/ })).toHaveAttribute('aria-current', 'true');
	});

	it('filters by type and offers more pages', async () => {
		const confirmed = item('1', { type: 'registration_confirmed', message: 'Confirmed one' });
		const reminder = item('2', { type: 'activity_reminder', message: 'Starts soon' });
		vi.mocked(notificationService.list)
			.mockResolvedValueOnce(pageOf([confirmed, reminder], { totalPages: 2 }))
			.mockResolvedValueOnce(pageOf([item('3', { message: 'Third one' })], { page: 2, totalPages: 2 }));
		renderPanel();
		await screen.findByText('Confirmed one');
		fireEvent.click(screen.getByRole('button', { name: 'Reminders' }));
		expect(screen.queryByText('Confirmed one')).toBeNull();
		expect(screen.getByText('Starts soon')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: /^All/ }));
		fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
		expect(await screen.findByText('Third one')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
	});
});

describe('NotificationPanel: mark as read on open setting', () => {
	it('leaves the item unread and offers Mark as read when the setting is off', async () => {
		const { notificationPreferencesService } = await import('../notification-settings/preferences.service');
		vi.mocked(notificationPreferencesService.get).mockResolvedValue({ matrix: {} as never, markReadOnOpen: false });
		setMockRoute('/notifications?id=9');
		vi.mocked(notificationService.resolveTarget).mockResolvedValue({ available: false, href: null });
		const unread = item('9', { message: 'Starts soon', type: 'activity_reminder' });
		vi.mocked(notificationService.list).mockResolvedValue(pageOf([unread]));
		vi.mocked(notificationService.markRead).mockResolvedValue({ ...unread, readAt: new Date().toISOString() });
		render(<NotificationsProvider enabled><NotificationPanel /></NotificationsProvider>);
		const button = await screen.findByRole('button', { name: 'Mark as read' });
		expect(notificationService.markRead).not.toHaveBeenCalled();
		fireEvent.click(button);
		await waitFor(() => expect(notificationService.markRead).toHaveBeenCalledWith('9'));
	});
});
