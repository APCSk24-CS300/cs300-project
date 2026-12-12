import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/mocks/node';
import { NotificationPanel } from './NotificationPanel';
import { notificationService } from './notification.service';
import type { NotificationItem, NotificationPage } from './types';

const base = 'http://localhost:8080/api/v1/notifications';
const item: NotificationItem = {
  notificationId: '101', recipientUserId: 'STUDENT', activityId: null,
  announcementId: null, appealId: null, targetType: null, targetId: null,
  type: 'activity_changed', message: 'Activity time changed',
  createdAt: '2026-12-06T02:00:00Z', readAt: null, delivery: null,
};
const page: NotificationPage = {
  items: [item], pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 }, unreadCount: 1,
};

describe.each(['backend', 'contract'] as const)('notification HTTP transport: %s envelope', (shape) => {
  const envelope = (data: unknown) => shape === 'backend'
    ? { success: true, statusCode: 200, payload: { message: 'OK (OK)', data } }
    : { success: true, data };

  it('renders a populated inbox through the actual API client and service', async () => {
    server.use(http.get(base, () => HttpResponse.json(envelope(page))));
    render(<NotificationPanel />);
    expect(await screen.findByRole('button', { name: /Activity time changed/ })).toBeInTheDocument();
    expect(screen.queryByText('Notifications could not be loaded')).not.toBeInTheDocument();
  });

  it('renders an empty inbox through the actual API client and service', async () => {
    server.use(http.get(base, () => HttpResponse.json(envelope({
      ...page, items: [], unreadCount: 0,
      pagination: { ...page.pagination, totalItems: 0 },
    }))));
    render(<NotificationPanel />);
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
    expect(screen.queryByText('Notifications could not be loaded')).not.toBeInTheDocument();
  });

  it('reads unread counts, mark-read results, targets, and delivery retries', async () => {
    const read = { ...item, readAt: '2026-12-06T03:00:00Z' };
    const target = { available: true, href: '/student/registrations' };
    const delivery = {
      deliveryId: '10', notificationId: '101', channel: 'email', status: 'sent',
      attemptCount: 1, lastError: null, sentAt: '2026-12-06T03:00:00Z', lastAttemptAt: '2026-12-06T03:00:00Z',
    };
    server.use(
      http.get(`${base}/unread-count`, () => HttpResponse.json(envelope({ unreadCount: 2 }))),
      http.patch(`${base}/101/read`, () => HttpResponse.json(envelope(read))),
      http.get(`${base}/101/target`, () => HttpResponse.json(envelope(target))),
      http.post(`${base}/101/delivery/retry`, () => HttpResponse.json(envelope(delivery))),
    );
    expect(await notificationService.unreadCount()).toBe(2);
    expect(await notificationService.markRead('101')).toEqual(read);
    expect(await notificationService.resolveTarget('101')).toEqual(target);
    expect(await notificationService.retryDelivery('101')).toEqual(delivery);
  });
});

it('rejects a successful response with no notification data', async () => {
  server.use(http.get(base, () => HttpResponse.json({ success: true, statusCode: 200, payload: { message: 'OK' } })));
  await expect(notificationService.list()).rejects.toMatchObject({ status: 200, code: 'UNKNOWN' });
});
