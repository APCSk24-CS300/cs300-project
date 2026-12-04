import { http, HttpResponse } from 'msw';
import type { NotificationItem } from '@/features/notifications/types';

const notifications: NotificationItem[] = [
	{
		notificationId: '1',
		recipientUserId: 'SEED-STUDENT-1',
		activityId: 'ACT001',
		announcementId: null,
		appealId: null,
		targetType: 'activity',
		targetId: 'ACT001',
		type: 'activity_announcement',
		message: 'Research Skills Bootcamp: prepare your student ID and laptop.',
		createdAt: '2026-12-03T09:00:00+07:00',
		readAt: null,
		delivery: {
			deliveryId: '1',
			notificationId: '1',
			channel: 'email',
			status: 'pending',
			attemptCount: 0,
			lastError: null,
			sentAt: null
		}
	},
	{
		notificationId: '2',
		recipientUserId: 'SEED-STUDENT-1',
		activityId: 'ACT001',
		announcementId: null,
		appealId: null,
		targetType: 'registration',
		targetId: 'ACT001',
		type: 'registration_confirmed',
		message: 'Your registration for the Research Skills Bootcamp is confirmed.',
		createdAt: '2026-12-02T08:30:00+07:00',
		readAt: '2026-12-02T09:00:00+07:00',
		delivery: {
			deliveryId: '2',
			notificationId: '2',
			channel: 'email',
			status: 'sent',
			attemptCount: 1,
			lastError: null,
			sentAt: '2026-12-02T08:31:00+07:00'
		}
	}
];

export const notificationHandlers = [
	http.get('http://localhost:8080/api/v1/notifications', ({ request }) => {
		const url = new URL(request.url);
		const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
		const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 20)));
		const unreadOnly = url.searchParams.get('unreadOnly') === 'true';
		const owned = unreadOnly ? notifications.filter(item => item.readAt === null) : notifications;
		const offset = (page - 1) * limit;
		const items = owned.slice(offset, offset + limit);
		const totalItems = owned.length;
		return HttpResponse.json({
			success: true,
			data: {
				items,
				pagination: { page, limit, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)) },
				unreadCount: notifications.filter(item => item.readAt === null).length
			}
		});
	}),
	http.get('http://localhost:8080/api/v1/notifications/unread-count', () =>
		HttpResponse.json({
			success: true,
			data: { unreadCount: notifications.filter(item => item.readAt === null).length }
		})
	),
	http.patch('http://localhost:8080/api/v1/notifications/:notificationId/read', ({ params }) => {
		const item = notifications.find(value => value.notificationId === String(params.notificationId));
		if (!item) return HttpResponse.json({ success: false, code: 'NOT_FOUND', message: 'Notification not found' }, { status: 404 });
		item.readAt ??= new Date().toISOString();
		return HttpResponse.json({ success: true, data: item });
	}),
	http.post('http://localhost:8080/api/v1/notifications/:notificationId/delivery/retry', ({ params }) => {
		const item = notifications.find(value => value.notificationId === String(params.notificationId));
		if (!item || !item.delivery) return HttpResponse.json({ success: false, code: 'NOT_FOUND', message: 'Notification not found' }, { status: 404 });
		if (item.delivery.status === 'sent') return HttpResponse.json({ success: false, code: 'DELIVERY_ALREADY_SENT', message: 'Email delivery is already sent' }, { status: 409 });
		if (item.delivery.attemptCount >= 3) return HttpResponse.json({ success: false, code: 'EMAIL_RETRY_LIMIT_REACHED', message: 'Email retry limit reached' }, { status: 409 });
		item.delivery.status = 'retrying';
		item.delivery.attemptCount += 1;
		item.delivery.lastError = null;
		return HttpResponse.json({ success: true, data: item.delivery });
	})
];
