'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/libs/cn';
import { NOTIFICATION_KINDS, isUnread, kindOf, splitReason } from './notification-kind';
import { useNotificationText } from './use-notification-text';
import type { NotificationItem as Notification } from './types';

/** One row of the inbox. The whole row is a button; the selected row says so with aria-current. */
export function NotificationRow({ item, selected, onSelect }: { item: Notification; selected: boolean; onSelect: (item: Notification) => void }) {
	const t = useTranslations('notifications');
	const text = useNotificationText();
	const { Icon, tint } = NOTIFICATION_KINDS[kindOf(item)];
	const unread = isUnread(item);
	return (
		<button
			type="button"
			onClick={() => onSelect(item)}
			aria-current={selected ? 'true' : undefined}
			className={cn(
				'flex w-full items-start gap-3.5 rounded-card border p-4 text-left transition-[background-color,box-shadow,border-color]',
				unread ? 'border-divider bg-surface shadow-card' : 'border-divider bg-surface-muted/60',
				selected && 'border-primary ring-[3px] ring-primary/15'
			)}
		>
			<span aria-hidden="true" className={cn('flex size-[2.625rem] shrink-0 items-center justify-center rounded-full', tint)}>
				<Icon className="size-5" />
			</span>
			<span className="min-w-0 flex-1">
				<span className="flex items-start justify-between gap-2">
					<span className={cn('text-[0.9375rem] leading-snug text-heading', unread ? 'font-bold' : 'font-semibold text-text-muted')}>{text.title(item)}</span>
					{unread ? <><span aria-hidden="true" className="mt-1.5 size-2.5 shrink-0 rounded-full bg-primary-bright" /><span className="sr-only">{t('unread')}</span></> : null}
				</span>
				<span className="mt-0.5 line-clamp-2 text-[0.8125rem] leading-relaxed text-text-muted">{splitReason(item.message).body}</span>
				<span className="mt-2 flex flex-wrap items-center gap-2">
					<span className={cn('rounded-pill px-2.5 py-0.5 text-xs font-semibold', tint)}>{text.kindLabel(item)}</span>
					<span className="text-xs text-text-muted">{text.listTime(item)}</span>
				</span>
			</span>
		</button>
	);
}
