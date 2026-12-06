'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { CloseSmallIcon } from '@/components/icons/NotificationIcons';
import { cn } from '@/libs/cn';
import { NOTIFICATION_KINDS, kindOf, splitReason } from './notification-kind';
import type { NotificationItem } from './types';

const DISMISS_MS = 5000;

export interface ToastData { id: string; item: NotificationItem }

const ACTION_KEY = { confirmed: 'view', cancelled: 'details', reminder: 'open', update: 'details', system: 'view' } as const;

/** One toast: type icon, bold title, a one-line description and one action. Pauses while hovered or focused. */
export function NotificationToast({ toast, onDismiss }: { toast: ToastData; onDismiss: (id: string) => void }) {
	const t = useTranslations('notifications');
	const kind = kindOf(toast.item);
	const { Icon, tint, titleKey } = NOTIFICATION_KINDS[kind];
	const [paused, setPaused] = useState(false);
	const remaining = useRef(DISMISS_MS);
	const startedAt = useRef(0);

	useEffect(() => {
		if (paused) return;
		startedAt.current = Date.now();
		const timer = window.setTimeout(() => onDismiss(toast.id), remaining.current);
		return () => {
			window.clearTimeout(timer);
			remaining.current = Math.max(800, remaining.current - (Date.now() - startedAt.current));
		};
	}, [paused, onDismiss, toast.id]);

	return (
		<div
			role="status"
			onMouseEnter={() => setPaused(true)}
			onMouseLeave={() => setPaused(false)}
			onFocus={() => setPaused(true)}
			onBlur={() => setPaused(false)}
			className="pointer-events-auto flex w-full max-w-sm animate-pop-in items-start gap-3 rounded-card border border-divider bg-surface p-3.5 shadow-lg"
		>
			<span aria-hidden="true" className={cn('flex size-10 shrink-0 items-center justify-center rounded-full', tint)}>
				<Icon className="size-5" />
			</span>
			<div className="min-w-0 flex-1">
				<p className="text-sm font-bold text-heading">{t(titleKey)}</p>
				<p className="mt-0.5 truncate text-[0.8125rem] text-text-muted">{splitReason(toast.item.message).body}</p>
				<Link
					href={`/notifications?id=${encodeURIComponent(toast.item.notificationId)}`}
					onClick={() => onDismiss(toast.id)}
					className="mt-2 inline-flex min-h-9 items-center rounded-button bg-primary px-3.5 text-[0.8125rem] font-semibold text-on-primary hover:bg-primary-dark"
				>
					{t(`toast.${ACTION_KEY[kind]}`)}
				</Link>
			</div>
			<button
				type="button"
				onClick={() => onDismiss(toast.id)}
				aria-label={t('toast.dismiss')}
				className="flex size-9 shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-surface-muted hover:text-heading"
			>
				<CloseSmallIcon className="size-4" />
			</button>
		</div>
	);
}

export function NotificationToastViewport({ toasts, onDismiss }: { toasts: ToastData[]; onDismiss: (id: string) => void }) {
	if (toasts.length === 0) return null;
	return (
		<div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-3 sm:inset-x-auto sm:right-6 sm:bottom-6">
			{toasts.map(toast => <NotificationToast key={toast.id} toast={toast} onDismiss={onDismiss} />)}
		</div>
	);
}
