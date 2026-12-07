'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { BellIcon } from '@/components/icons/NotificationIcons';
import { NotificationDropdown } from './NotificationDropdown';
import { useNotifications } from './NotificationsProvider';

/** The header bell: unread badge, and a popover with the latest notifications. */
export function NotificationBell() {
	const t = useTranslations('notifications');
	const store = useNotifications();
	const [open, setOpen] = useState(false);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const panelId = useId();

	useEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setOpen(false);
				buttonRef.current?.focus();
			}
		};
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as Node;
			if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
		};
		document.addEventListener('keydown', onKeyDown);
		document.addEventListener('pointerdown', onPointerDown);
		return () => {
			document.removeEventListener('keydown', onKeyDown);
			document.removeEventListener('pointerdown', onPointerDown);
		};
	}, [open]);

	if (!store?.enabled) return null;
	const count = store.unreadCount;

	return (
		<div className="relative">
			<button
				ref={buttonRef}
				type="button"
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				aria-label={t('bell.label', { count })}
				onClick={() => setOpen(value => !value)}
				className="relative flex size-11 items-center justify-center rounded-full border border-divider bg-surface text-heading transition-colors hover:bg-surface-muted"
			>
				<BellIcon className="size-5" />
				{count > 0 ? (
					<span
						aria-hidden="true"
						className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[0.6875rem] font-bold leading-none text-on-primary ring-2 ring-surface"
					>
						{count > 9 ? '9+' : count}
					</span>
				) : null}
			</button>
			{open ? <NotificationDropdown id={panelId} panelRef={panelRef} onClose={() => setOpen(false)} /> : null}
		</div>
	);
}
