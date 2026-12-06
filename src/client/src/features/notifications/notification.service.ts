import { api, unwrap } from '@/libs/api-client';

import type { NotificationItem, NotificationPage, NotificationDelivery } from './types';

interface Envelope<T> {
	success: boolean;
	data: T;
}

export interface NotificationTargetResolution { available: boolean; href: string | null }

export const notificationService = {
	async list(page = 1, limit = 20, unreadOnly = false): Promise<NotificationPage> {
		const params = new URLSearchParams({ page: String(page), limit: String(limit), unreadOnly: String(unreadOnly) });
		return unwrap(await api.get<Envelope<NotificationPage>>(`/notifications?${params.toString()}`));
	},

	async unreadCount(): Promise<number> {
		const data = unwrap(await api.get<Envelope<{ unreadCount: number }>>('/notifications/unread-count'));
		return data.unreadCount;
	},

	async markRead(notificationId: string): Promise<NotificationItem> {
		return unwrap(await api.patch<Envelope<NotificationItem>>(
			`/notifications/${encodeURIComponent(notificationId)}/read`,
			{}
		));
	},

	async resolveTarget(notificationId: string): Promise<NotificationTargetResolution> {
		return unwrap(await api.get<Envelope<NotificationTargetResolution>>(
			`/notifications/${encodeURIComponent(notificationId)}/target`
		));
	},

	async retryDelivery(notificationId: string): Promise<NotificationDelivery> {
		return unwrap(await api.post<Envelope<NotificationDelivery>>(
			`/notifications/${encodeURIComponent(notificationId)}/delivery/retry`,
			{}
		));
	}
};
