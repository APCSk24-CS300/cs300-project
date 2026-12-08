'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type Ref } from 'react';
import { CheckAllIcon, SlidersIcon } from '@/components/icons/NotificationIcons';
import { cn } from '@/libs/cn';
import { SETTINGS_PATH } from '@/libs/route-access';
import { NOTIFICATION_KINDS, isUnread, kindOf, splitReason } from './notification-kind';
import { useNotifications } from './NotificationsProvider';
import { useNotificationText } from './use-notification-text';

const ROWS = 5;

export function NotificationDropdown({ id, panelRef, onClose }: { id: string; panelRef: Ref<HTMLDivElement>; onClose: () => void }) {
	const t = useTranslations('notifications');
	const store = useNotifications()!;
	const text = useNotificationText();
	const [tab, setTab] = useState<'all' | 'unread'>('all');
	const [busy, setBusy] = useState(false);
	const unread = store.unreadCount;
	const rows = (tab === 'unread' ? store.latest.filter(isUnread) : store.latest).slice(0, ROWS);

	async function markAll() {
		setBusy(true);
		try { await store.markAllRead(); } finally { setBusy(false); }
	}

	return (
		<div
			ref={panelRef}
			id={id}
			role="dialog"
			aria-label={t('title')}
			className="absolute right-0 z-40 mt-2 w-[25rem] max-w-[calc(100vw-1.5rem)] origin-top-right animate-pop-in overflow-hidden rounded-card border border-divider bg-surface shadow-lg"
		>
			<div className="flex items-center justify-between gap-2 px-4 pt-4">
				<div className="flex items-center gap-2">
					<h2 className="text-base font-extrabold text-heading">{t('title')}</h2>
					{unread > 0 ? <span className="rounded-pill bg-info-surface px-2 py-0.5 text-xs font-bold text-primary">{t('dropdown.newCount', { count: unread })}</span> : null}
				</div>
				<button
					type="button"
					onClick={() => void markAll()}
					disabled={busy || unread === 0}
					className="inline-flex min-h-9 items-center gap-1.5 rounded-button px-2.5 text-[0.8125rem] font-semibold text-primary hover:bg-hover-tint disabled:cursor-not-allowed disabled:text-text-muted disabled:hover:bg-transparent"
				>
					<CheckAllIcon className="size-4" />
					{t('markAllRead')}
				</button>
			</div>
			<div role="tablist" aria-label={t('title')} className="mt-3 flex gap-1 border-b border-divider px-4">
				{(['all', 'unread'] as const).map(value => (
					<button
						key={value}
						type="button"
						role="tab"
						aria-selected={tab === value}
						onClick={() => setTab(value)}
						className={cn(
							'-mb-px min-h-10 border-b-2 px-3 text-sm font-semibold transition-colors',
							tab === value ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-heading'
						)}
					>
						{value === 'all' ? t('tab.all') : t('tab.unreadCount', { count: unread })}
					</button>
				))}
			</div>
			<ul className="max-h-[26rem] overflow-y-auto p-2" aria-label={t('title')}>
				{store.status === 'loading' ? <li className="px-3 py-6 text-center text-sm text-text-muted" role="status">{t('loading')}</li> : null}
				{store.status === 'error' ? <li className="px-3 py-6 text-center text-sm text-text-muted">{t('dropdown.loadFailed')}</li> : null}
				{store.status === 'ready' && rows.length === 0 ? (
					<li className="px-3 py-8 text-center text-sm text-text-muted">{tab === 'unread' ? t('empty.unreadTitle') : t('empty.title')}</li>
				) : null}
				{rows.map(item => {
					const { Icon, tint } = NOTIFICATION_KINDS[kindOf(item)];
					const isNew = isUnread(item);
					return (
						<li key={item.notificationId}>
							<Link
								href={`/notifications?id=${encodeURIComponent(item.notificationId)}`}
								onClick={() => { if (store.markReadOnOpen) void store.markRead(item); onClose(); }}
								className={cn('flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-surface-muted', isNew && 'bg-info-surface/60')}
							>
								<span aria-hidden="true" className={cn('flex size-[2.375rem] shrink-0 items-center justify-center rounded-full', tint)}>
									<Icon className="size-[1.125rem]" />
								</span>
								<span className="min-w-0 flex-1">
									<span className={cn('block truncate text-sm text-heading', isNew ? 'font-bold' : 'font-semibold')}>{text.title(item)}</span>
									<span className="block truncate text-[0.8125rem] text-text-muted">{splitReason(item.message).body}</span>
								</span>
								<span className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
									<span className="text-xs text-text-muted">{text.shortAge(item)}</span>
									{isNew ? <><span aria-hidden="true" className="size-2.5 rounded-full bg-primary-bright" /><span className="sr-only">{t('unread')}</span></> : null}
								</span>
							</Link>
						</li>
					);
				})}
			</ul>
			<div className="flex items-center gap-2 border-t border-divider p-3">
				<Link
					href="/notifications"
					onClick={onClose}
					className="flex min-h-11 flex-1 items-center justify-center rounded-button bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-dark"
				>
					{t('dropdown.viewAll')}
				</Link>
				<Link
					href={`${SETTINGS_PATH}#notifications`}
					onClick={onClose}
					aria-label={t('preferences')}
					title={t('preferences')}
					className="flex size-11 shrink-0 items-center justify-center rounded-button border border-divider text-heading hover:bg-surface-muted"
				>
					<SlidersIcon className="size-5" />
				</Link>
			</div>
		</div>
	);
}
