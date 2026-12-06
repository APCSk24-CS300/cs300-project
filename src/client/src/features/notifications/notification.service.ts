import { api, unwrap, unwrapServiceResponse, type ServiceResponseEnvelope } from '@/libs/api-client';

import type { NotificationItem, NotificationPage, NotificationDelivery } from './types';

type Envelope<T> = { success: boolean; data: T } | ServiceResponseEnvelope<T>;

/** Live Express responses use payload.data; the documented contract and MSW use data. */
function unwrapNotification<T>(envelope: Envelope<T>): T {
	return 'payload' in envelope ? unwrapServiceResponse(envelope) : unwrap(envelope);
}

export interface NotificationTargetResolution { available: boolean; href: string | null }

export const notificationService = {
	async list(page = 1, limit = 20, unreadOnly = false): Promise<NotificationPage> {
		const params = new URLSearchParams({ page: String(page), limit: String(limit), unreadOnly: String(unreadOnly) });
		return unwrapNotification(await api.get<Envelope<NotificationPage>>(`/notifications?${params.toString()}`));
	},

	async unreadCount(): Promise<number> {
		const data = unwrapNotification(await api.get<Envelope<{ unreadCount: number }>>('/notifications/unread-count'));
		return data.unreadCount;
	},

	async markRead(notificationId: string): Promise<NotificationItem> {
		return unwrapNotification(await api.patch<Envelope<NotificationItem>>(
			`/notifications/${encodeURIComponent(notificationId)}/read`,
			{}
		));
	},

	async resolveTarget(notificationId: string): Promise<NotificationTargetResolution> {
		return unwrapNotification(await api.get<Envelope<NotificationTargetResolution>>(
			`/notifications/${encodeURIComponent(notificationId)}/target`
		));
	},

	async retryDelivery(notificationId: string): Promise<NotificationDelivery> {
		return unwrapNotification(await api.post<Envelope<NotificationDelivery>>(
			`/notifications/${encodeURIComponent(notificationId)}/delivery/retry`,
			{}
		));
	}
};
