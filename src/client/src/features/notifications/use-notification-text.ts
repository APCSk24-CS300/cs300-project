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
		title: (item: NotificationItem) => {
			const titles: Record<string, string> = locale === 'vi' ? {
				request_submitted:'Đã gửi yêu cầu', request_decision:'Kết quả yêu cầu và khiếu nại', request_assigned:'Yêu cầu được phân công', request_updated:'Yêu cầu có cập nhật',
				training_score_preliminary:'Điểm rèn luyện sơ bộ', training_score_final:'Điểm rèn luyện chính thức',
				participation_verification_reminder:'Nhắc xác minh tham gia', participation_verification_overdue:'Quá hạn xác minh tham gia',
			} : {
				request_submitted:'Request submitted', request_decision:'Request and appeal decision', request_assigned:'Request assigned', request_updated:'Request updated',
				training_score_preliminary:'Preliminary training score', training_score_final:'Final training score',
				participation_verification_reminder:'Participation verification reminder', participation_verification_overdue:'Participation verification overdue',
			};
			return Object.hasOwn(titles,item.type) ? titles[item.type] : t(NOTIFICATION_KINDS[kindOf(item)].titleKey);
		},
		kindLabel: (item: NotificationItem) => {
			if (["request_submitted","request_decision","request_assigned","request_updated"].includes(item.type)) return locale === "vi" ? "Yêu cầu và khiếu nại" : "Requests and appeals";
			if (["training_score_preliminary","training_score_final"].includes(item.type)) return locale === "vi" ? "Điểm rèn luyện" : "Training scores";
			return t(NOTIFICATION_KINDS[kindOf(item)].labelKey);
		},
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
