import type { ComponentType, SVGProps } from 'react';
import {
	CheckCircleIcon,
	ClockIcon,
	InfoCircleIcon,
	SparkleIcon,
	XCircleIcon
} from '@/components/icons/NotificationIcons';
import { INTL_TAG, TIME_ZONE, type Locale } from '@/i18n/config';
import type { NotificationItem } from './types';

/**
 * How a notification looks: defined once so the bell, the list, the detail and the toast agree.
 * The tints reuse the app's theme tokens (they follow the dark theme); each kind also has its own
 * icon and label, so colour is never the only signal.
 */
export type NotificationKind = 'confirmed' | 'cancelled' | 'reminder' | 'update' | 'system';

export type NotificationCategory = 'all' | 'registrations' | 'reminders' | 'announcements';

interface KindConfig {
	Icon: ComponentType<SVGProps<SVGSVGElement>>;
	/** Circle behind the icon, and the chip: the same tint for both. */
	tint: string;
	labelKey: `kind.${NotificationKind}`;
	titleKey: `headline.${NotificationKind}`;
	category: Exclude<NotificationCategory, 'all'>;
}

export const NOTIFICATION_KINDS: Record<NotificationKind, KindConfig> = {
	confirmed: { Icon: CheckCircleIcon, tint: 'bg-success/15 text-success', labelKey: 'kind.confirmed', titleKey: 'headline.confirmed', category: 'registrations' },
	cancelled: { Icon: XCircleIcon, tint: 'bg-danger-surface text-danger', labelKey: 'kind.cancelled', titleKey: 'headline.cancelled', category: 'registrations' },
	reminder: { Icon: ClockIcon, tint: 'bg-info-surface text-primary', labelKey: 'kind.reminder', titleKey: 'headline.reminder', category: 'reminders' },
	update: { Icon: InfoCircleIcon, tint: 'bg-warning/15 text-warning', labelKey: 'kind.update', titleKey: 'headline.update', category: 'announcements' },
	system: { Icon: SparkleIcon, tint: 'bg-surface-muted text-text-muted', labelKey: 'kind.system', titleKey: 'headline.system', category: 'announcements' }
};

const BY_TYPE: Record<string, NotificationKind> = {
	registration_confirmed: 'confirmed',
	registration_promoted: 'confirmed',
	registration_cancelled: 'cancelled',
	registration_rejected: 'cancelled',
	registration_waitlisted: 'update',
	activity_cancelled: 'cancelled',
	activity_capacity_cancelled: 'cancelled',
	activity_reminder: 'reminder',
	participation_verification_reminder: 'reminder',
	participation_verification_overdue: 'reminder',
	activity_schedule_changed: 'update',
	activity_changed: 'update',
	activity_announcement: 'update',
	activity_capacity_waitlisted: 'update',
	request_submitted: 'update',
	request_decision: 'update',
	request_assigned: 'update',
	request_updated: 'update',
	training_score_preliminary: 'system',
	training_score_final: 'system',
	ai_flag_created: 'system'
};

/** The API gives a type code and free text; an unknown code falls back to what the text says, then to "system". */
export function kindOf(item: Pick<NotificationItem, 'type' | 'message'>): NotificationKind {
	const known = BY_TYPE[item.type] ?? BY_TYPE[item.type.replaceAll('.', '_')];
	if (known) return known;
	const text = item.message.toLowerCase();
	if (/\b(cancel|cancelled|canceled|reject|rejected)\b|đã bị hủy|đã hủy|bị từ chối/.test(text)) return 'cancelled';
	if (/\b(confirm|confirmed|promoted)\b|đã được xác nhận|đã xác nhận/.test(text)) return 'confirmed';
	if (/\b(reminder|starts? soon|starting soon)\b|nhắc nhở|sắp bắt đầu|sắp diễn ra/.test(text)) return 'reminder';
	if (/thay đổi lịch|đổi lịch|danh sách chờ/.test(text)) return 'update';
	return 'system';
}

export function categoryOf(item: Pick<NotificationItem, 'type' | 'message'>): Exclude<NotificationCategory, 'all'> {
	return NOTIFICATION_KINDS[kindOf(item)].category;
}

/** The API has no reason field; a trailing "Reason: …" in the message is shown in its own box. */
export function splitReason(message: string): { body: string; reason: string | null } {
	const match = /^([\s\S]*?)\s*\bReason:\s*([\s\S]+)$/i.exec(message);
	if (!match) return { body: message, reason: null };
	return { body: match[1]!.trim() || message, reason: match[2]!.trim() };
}

/** The API has no activity title; read it from quoted Vietnamese/English text or English registration wording, skipping raw IDs. */
export function activityTitleOf(message: string): string | null {
	const quoted = /[“"]([^“”"]{3,})[”"]/.exec(message)?.[1]?.trim();
	const english = /\bfor (?:the )?(.+?)(?: (?:is|was|has|have|will|starts?|begins?)\b|[.:,]|$)/i.exec(message)?.[1]?.trim();
	const title = quoted ?? english;
	if (!title || title.length <= 2) return null;
	if (/^(REG|ACT|APP)-[A-Z0-9-]+$/i.test(title)) return null;
	return title;
}

export function isUnread(item: Pick<NotificationItem, 'readAt'>): boolean {
	return item.readAt === null;
}

/* ---- dates, in the school's time zone ---- */

function parts(date: Date, locale: Locale) {
	const out: Record<string, string> = {};
	for (const part of new Intl.DateTimeFormat(INTL_TAG[locale], {
		timeZone: TIME_ZONE,
		year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
	}).formatToParts(date)) out[part.type] = part.value;
	if (out.hour === '24') out.hour = '00';
	return out;
}

function dayKey(date: Date): string {
	const p = parts(date, 'en');
	return `${p.year}-${p.month}-${p.day}`;
}

export type DateGroup = 'today' | 'yesterday' | 'earlier';

export function groupOf(value: string, now = new Date()): DateGroup {
	const day = dayKey(new Date(value));
	if (day === dayKey(now)) return 'today';
	if (day === dayKey(new Date(now.getTime() - 24 * 3600 * 1000))) return 'yesterday';
	return 'earlier';
}

/** "HH:mm" */
export function timeOf(value: string, locale: Locale): string {
	const p = parts(new Date(value), locale);
	return `${p.hour}:${p.minute}`;
}

/** "dd/MM/yyyy" */
export function dateOf(value: string, locale: Locale): string {
	const p = parts(new Date(value), locale);
	return `${p.day}/${p.month}/${p.year}`;
}

/** "HH:mm · dd/MM/yyyy" */
export function fullStamp(value: string, locale: Locale): string {
	return `${timeOf(value, locale)} · ${dateOf(value, locale)}`;
}

/** Whole minutes / hours / days since the notification, for compact rows. */
export function ageOf(value: string, now = new Date()): { unit: 'now' | 'minutes' | 'hours' | 'days'; n: number } {
	const minutes = Math.max(0, Math.floor((now.getTime() - new Date(value).getTime()) / 60000));
	if (minutes < 1) return { unit: 'now', n: 0 };
	if (minutes < 60) return { unit: 'minutes', n: minutes };
	if (minutes < 60 * 24) return { unit: 'hours', n: Math.floor(minutes / 60) };
	return { unit: 'days', n: Math.floor(minutes / (60 * 24)) };
}
