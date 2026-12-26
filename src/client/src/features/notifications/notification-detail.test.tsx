import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NotificationDetail } from './NotificationDetail';
import type { NotificationItem } from './types';
import { notificationService } from './notification.service';

vi.mock('./notification.service', () => ({
	notificationService: {
		resolveTarget: vi.fn().mockResolvedValue({ available: false, href: null })
	}
}));

const item: NotificationItem = {
	notificationId: '1', recipientUserId: 'STUDENT-1', activityId: 'ACT-1',
	announcementId: null, appealId: null, targetType: 'activity', targetId: 'ACT-1',
	type: 'activity_changed', message: 'Activity time changed',
	createdAt: '2026-12-03T09:00:00+07:00', readAt: null,
	delivery: { deliveryId: '1', notificationId: '1', channel: 'email', status: 'exhausted', attemptCount: 3, lastAttemptAt: '2026-12-03T09:00:00+07:00', lastError: 'Unavailable', sentAt: null }
};

describe('NotificationDetail', () => {
	beforeEach(() => {
		vi.mocked(notificationService.resolveTarget).mockResolvedValue({ available: false, href: null });
	});
	it('hides the internal activity ID and the email retry action', async () => {
		render(<NotificationDetail item={item} />);
		await screen.findByText('Related context is no longer available.');
		expect(screen.queryByText('Related activity')).toBeNull();
		expect(screen.queryByText(/#ACT-1/)).toBeNull();
		expect(screen.queryByRole('button', { name: 'Retry email delivery' })).toBeNull();
	});

	it('shows a safe unavailable state when the related target is missing', async () => {
		render(<NotificationDetail item={{ ...item, targetId: null }} />);
		expect(await screen.findByText('Related context is no longer available.')).toBeTruthy();
	});

	it('links to context only after the server confirms it is available', async () => {
		vi.mocked(notificationService.resolveTarget).mockResolvedValueOnce({ available: true, href: '/student/activities/ACT-1' });
		render(<NotificationDetail item={{ ...item, message: 'Registration for the Research Workshop is confirmed.' }} />);
		expect(await screen.findByRole('link', { name: 'Research Workshop' })).toHaveAttribute('href', '/student/activities/ACT-1');
		expect(await screen.findByRole('link', { name: 'View activity' })).toHaveAttribute('href', '/student/activities/ACT-1');
	});

	it('omits the email retry action while delivery is pending or sent', async () => {
		const pending = { ...item, delivery: { ...item.delivery!, status: 'pending' as const, attemptCount: 0 } };
		const { rerender } = render(<NotificationDetail item={pending} />);
		await screen.findByText('Related context is no longer available.');
		expect(screen.queryByRole('button', { name: 'Retry email delivery' })).toBeNull();
		rerender(<NotificationDetail item={{ ...item, delivery: { ...item.delivery!, status: 'sent', sentAt: '2026-12-03T10:00:00+07:00' } }} />);
		expect(screen.queryByRole('button', { name: 'Retry email delivery' })).toBeNull();
	});
});

describe('NotificationDetail content', () => {
	beforeEach(() => {
		vi.mocked(notificationService.resolveTarget).mockResolvedValue({ available: false, href: null });
	});

	it('shows the reason in its own box and My Registrations for a student', async () => {
		render(
			<NotificationDetail
				item={{ ...item, delivery: null, type: 'registration_cancelled', message: 'Your registration was cancelled. Reason: The activity is full.' }}
				registrationsHref="/student/registrations"
			/>
		);
		expect(await screen.findByText('The activity is full.')).toBeTruthy();
		expect(screen.getByText('Reason')).toBeTruthy();
		expect(screen.getByRole('link', { name: 'My Registrations' })).toHaveAttribute('href', '/student/registrations');
		expect(screen.getByRole('heading', { name: 'Registration cancelled' })).toBeTruthy();
	});
});
