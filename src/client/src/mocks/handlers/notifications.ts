import { http, HttpResponse } from 'msw';
import type { NotificationItem } from '@/features/notifications/types';
import { readDb } from '@/mocks/db/store';
import { bearerFrom, verifyToken } from '@/mocks/utils/token';

const notifications: NotificationItem[] = [
	{
		notificationId: '1',
		recipientUserId: 'user-001',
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
			sentAt: null,
			lastAttemptAt: null
		}
	},
	{
		notificationId: '4',
		recipientUserId: 'user-001',
		activityId: 'ACT002',
		announcementId: null,
		appealId: null,
		targetType: 'activity',
		targetId: 'ACT002',
		type: 'activity_reminder',
		message: 'Your registration for the Community Volunteer Day starts soon.',
		createdAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
		readAt: null,
		delivery: null
	},
	{
		notificationId: '5',
		recipientUserId: 'user-001',
		activityId: 'ACT003',
		announcementId: null,
		appealId: null,
		targetType: 'registration',
		targetId: 'ACT003',
		type: 'registration_cancelled',
		message: 'Your registration for the Career Talk was cancelled. Reason: The session was moved to next semester.',
		createdAt: '2026-12-02T10:00:00+07:00',
		readAt: null,
		delivery: null
	},
	{
		notificationId: '2',
		recipientUserId: 'user-001',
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
			sentAt: '2026-12-02T08:31:00+07:00',
			lastAttemptAt: '2026-12-02T08:31:00+07:00'
		}
	},
	{
		notificationId: '3',
		recipientUserId: 'user-001',
		activityId: null,
		announcementId: null,
		appealId: 'APPEAL-1',
		targetType: 'request',
		targetId: 'APPEAL-1',
		type: 'request_decision',
		message: 'Your request status was updated.',
		createdAt: '2026-12-01T08:00:00+07:00',
		readAt: '2026-12-01T09:00:00+07:00',
		delivery: null
	}
];

function authorizedRecipient(request: Request): { id: string } | Response {
	const claims = verifyToken(bearerFrom(request));
	if (!claims) return HttpResponse.json({ success: false, code: 'UNAUTHORIZED', message: 'Sign in to view notifications' }, { status: 401 });
	const user = readDb().users.find(candidate => candidate.id === claims.sub);
	if (!user || user.status !== 'active') return HttpResponse.json({ success: false, code: 'FORBIDDEN', message: 'You do not have permission to view notifications' }, { status: 403 });
	if (user.role !== 'student' && user.role !== 'manager') return HttpResponse.json({ success: false, code: 'FORBIDDEN', message: 'You do not have permission to view notifications' }, { status: 403 });
	return { id: user.id };
}

function isResponse(value: { id: string } | Response): value is Response {
	return value instanceof Response;
}

export const notificationHandlers = [
	http.get('http://localhost:8080/api/v1/notifications', ({ request }) => {
		const recipient = authorizedRecipient(request);
		if (isResponse(recipient)) return recipient;
		const url = new URL(request.url);
		const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
		const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 20)));
		const unreadOnly = url.searchParams.get('unreadOnly') === 'true';
		const recipientItems = notifications.filter(item => item.recipientUserId === recipient.id);
		const owned = unreadOnly ? recipientItems.filter(item => item.readAt === null) : recipientItems;
		const offset = (page - 1) * limit;
		const items = owned.slice(offset, offset + limit);
		const totalItems = owned.length;
		return HttpResponse.json({
			success: true,
			data: {
				items,
				pagination: { page, limit, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)) },
				unreadCount: recipientItems.filter(item => item.readAt === null).length
			}
		});
	}),
	http.get('http://localhost:8080/api/v1/notifications/unread-count', ({ request }) => {
		const recipient = authorizedRecipient(request);
		if (isResponse(recipient)) return recipient;
		const recipientItems = notifications.filter(item => item.recipientUserId === recipient.id);
		return HttpResponse.json({
			success: true,
			data: { unreadCount: recipientItems.filter(item => item.readAt === null).length }
		});
	}),
	http.patch('http://localhost:8080/api/v1/notifications/:notificationId/read', ({ request, params }) => {
		const recipient = authorizedRecipient(request);
		if (isResponse(recipient)) return recipient;
		const item = notifications.find(value => value.recipientUserId === recipient.id && value.notificationId === String(params.notificationId));
		if (!item) return HttpResponse.json({ success: false, code: 'NOT_FOUND', message: 'Notification not found' }, { status: 404 });
		item.readAt ??= new Date().toISOString();
		return HttpResponse.json({ success: true, data: item });
	}),
	http.get('http://localhost:8080/api/v1/notifications/:notificationId/target', ({ request, params }) => {
		const recipient = authorizedRecipient(request);
		if (isResponse(recipient)) return recipient;
		const item = notifications.find(value => value.recipientUserId === recipient.id && value.notificationId === String(params.notificationId));
		if (!item) return HttpResponse.json({ success: false, code: 'NOT_FOUND', message: 'Notification not found' }, { status: 404 });
		const user = readDb().users.find(candidate => candidate.id === recipient.id);
		const available = Boolean(item.targetType && item.targetId);
		const href = available && user
			? ['activity', 'announcement'].includes(item.targetType!)
				? user.role === 'student' ? `/student/activities/${encodeURIComponent(item.targetId!)}` : `/manager/activities/${encodeURIComponent(item.targetId!)}`
				: ['registration', 'waiting_list'].includes(item.targetType!) && user.role === 'student'
					? `/student/activities/${encodeURIComponent(item.targetId!)}`
					: null
			: null;
		return HttpResponse.json({ success: true, data: { available: href !== null, href } });
	}),
	http.post('http://localhost:8080/api/v1/notifications/:notificationId/delivery/retry', ({ request, params }) => {
		const recipient = authorizedRecipient(request);
		if (isResponse(recipient)) return recipient;
		const item = notifications.find(value => value.recipientUserId === recipient.id && value.notificationId === String(params.notificationId));
		if (!item || !item.delivery) return HttpResponse.json({ success: false, code: 'NOT_FOUND', message: 'Notification not found' }, { status: 404 });
		if (item.delivery.status === 'sent') return HttpResponse.json({ success: false, code: 'DELIVERY_ALREADY_SENT', message: 'Email delivery is already sent' }, { status: 409 });
		if (item.delivery.attemptCount >= 3) return HttpResponse.json({ success: false, code: 'EMAIL_RETRY_LIMIT_REACHED', message: 'Email retry limit reached' }, { status: 409 });
		item.delivery.status = 'retrying';
		item.delivery.attemptCount += 1;
		item.delivery.lastAttemptAt = new Date().toISOString();
		item.delivery.lastError = null;
		return HttpResponse.json({ success: true, data: item.delivery });
	})
];
