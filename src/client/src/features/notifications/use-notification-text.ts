'use client';

import { useLocale, useTranslations } from 'next-intl';
import { parseLocale } from '@/i18n/config';
import { NOTIFICATION_KINDS, ageOf, dateOf, groupOf, kindOf, timeOf } from './notification-kind';
import type { NotificationItem } from './types';

/** The words around a notification, in the interface language. The message itself is never translated. */
export function useNotificationText() {
	const t = useTranslations('notifications');
	const locale = parseLocale(useLocale());
	return {
		locale,
		title: (item: NotificationItem) => t(NOTIFICATION_KINDS[kindOf(item)].titleKey),
		kindLabel: (item: NotificationItem) => t(NOTIFICATION_KINDS[kindOf(item)].labelKey),
		/** "14:05 · Today" for today and yesterday, otherwise "dd/MM/yyyy". */
		listTime: (item: NotificationItem) => {
			const group = groupOf(item.createdAt);
			if (group === 'today') return `${timeOf(item.createdAt, locale)} · ${t('group.today')}`;
			if (group === 'yesterday') return `${timeOf(item.createdAt, locale)} · ${t('group.yesterday')}`;
			return dateOf(item.createdAt, locale);
		},
		/** A short age for compact rows: "5m", "3h", "2d", then the date. */
		shortAge: (item: NotificationItem) => {
			const age = ageOf(item.createdAt);
			if (age.unit === 'now') return t('age.now');
			if (age.unit === 'days' && age.n >= 7) return dateOf(item.createdAt, locale);
			return t(`age.${age.unit}`, { n: age.n });
		}
	};
}
