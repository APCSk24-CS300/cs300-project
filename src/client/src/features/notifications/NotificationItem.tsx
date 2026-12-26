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
				'flex w-full items-start gap-2.5 rounded-lg border border-l-[3px] px-3 py-2.5 text-left transition-[background-color,box-shadow,border-color]',
				unread ? 'border-divider border-l-primary-bright bg-surface shadow-xs' : 'border-divider/80 border-l-transparent bg-surface-muted/45 hover:bg-surface-muted/75',
				selected && 'border-primary/50 border-l-primary bg-info-surface/70 ring-1 ring-primary/20 hover:bg-info-surface/70'
			)}
		>
			<span aria-hidden="true" className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full', tint)}>
				<Icon className="size-4" />
			</span>
			<span className="min-w-0 flex-1">
				<span className="flex items-start justify-between gap-2">
					<span className={cn('text-[0.8125rem] leading-snug', unread ? 'font-bold text-heading' : 'font-medium text-text-muted')}>{text.title(item)}</span>
					{unread ? <><span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-primary-bright" /><span className="sr-only">{t('unread')}</span></> : null}
				</span>
				<span className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-text-muted">{splitReason(item.message).body}</span>
				<span className="mt-1.5 flex flex-wrap items-center gap-1.5">
					<span className={cn('rounded-md px-1.5 py-0.5 text-[0.6875rem] font-semibold leading-none', tint)}>{text.kindLabel(item)}</span>
					<span className="text-[0.6875rem] text-text-muted">{text.listTime(item)}</span>
				</span>
			</span>
		</button>
	);
}
