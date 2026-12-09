import { api } from '@/libs/api-client';
import { unwrapNotification, type Envelope } from '@/features/notifications/notification-envelope';
import type { NotificationPreferences, NotificationPreferencesPatch } from './types';

export const notificationPreferencesService = {
	async get(): Promise<NotificationPreferences> {
		return unwrapNotification(await api.get<Envelope<NotificationPreferences>>('/notifications/preferences'));
	},

	async update(patch: NotificationPreferencesPatch): Promise<NotificationPreferences> {
		return unwrapNotification(await api.patch<Envelope<NotificationPreferences>>('/notifications/preferences', patch));
	}
};
