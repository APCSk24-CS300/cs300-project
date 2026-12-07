'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { notificationPreferencesService } from '@/features/notification-settings/preferences.service';
import { notificationService } from './notification.service';
import { NotificationToastViewport, type ToastData } from './NotificationToast';
import { kindOf } from './notification-kind';
import type { NotificationItem } from './types';

const POLL_MS = 60_000;
const LATEST = 20;
const TOAST_KINDS = new Set(['confirmed', 'cancelled', 'reminder', 'update']);

export interface NotificationsContextValue {
	/** False for roles without notifications: nothing is polled, and the bell and badges stay hidden. */
	enabled: boolean;
	unreadCount: number;
	/** The most recent notifications, newest first, with local read changes applied. */
	latest: NotificationItem[];
	status: 'loading' | 'ready' | 'error';
	/** The user's "mark as read when I open a notification" setting. */
	markReadOnOpen: boolean;
	setMarkReadOnOpen: (value: boolean) => void;
	/** Read times set in this session, so every view shows the same state without a reload. */
	readOverlay: Record<string, string>;
	refresh: () => Promise<void>;
	markRead: (item: NotificationItem) => Promise<NotificationItem | null>;
	markAllRead: () => Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

/** Null outside the provider (tests, public pages): the bell and badges then simply do not render. */
export function useNotifications(): NotificationsContextValue | null {
	return useContext(NotificationsContext);
}

export function NotificationsProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
	const [items, setItems] = useState<NotificationItem[]>([]);
	const [serverUnread, setServerUnread] = useState(0);
	const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
	const [overlay, setOverlay] = useState<Record<string, string>>({});
	const [markReadOnOpen, setMarkReadOnOpen] = useState(true);
	const [toasts, setToasts] = useState<ToastData[]>([]);
	const seen = useRef<Set<string> | null>(null);

	const refresh = useCallback(async () => {
		try {
			const page = await notificationService.list(1, LATEST, false);
			// The first load only learns what exists; later polls toast what is new and unread.
			if (seen.current === null) {
				seen.current = new Set(page.items.map(item => item.notificationId));
			} else {
				const fresh = page.items.filter(item => !seen.current!.has(item.notificationId) && item.readAt === null && TOAST_KINDS.has(kindOf(item)));
				for (const item of page.items) seen.current.add(item.notificationId);
				if (fresh.length > 0) setToasts(current => [...fresh.slice(0, 3).map(item => ({ id: item.notificationId, item })), ...current].slice(0, 4));
			}
			setItems(page.items);
			setServerUnread(page.unreadCount);
			setStatus('ready');
		} catch {
			setStatus(current => (current === 'ready' ? current : 'error'));
		}
	}, []);

	useEffect(() => {
		if (!enabled) return;
		void refresh();
		notificationPreferencesService.get().then(saved => setMarkReadOnOpen(saved.markReadOnOpen)).catch(() => undefined);
		const timer = window.setInterval(() => {
			if (document.visibilityState === 'visible') void refresh();
		}, POLL_MS);
		const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	}, [enabled, refresh]);

	const markRead = useCallback(async (item: NotificationItem) => {
		if (item.readAt !== null) return item;
		let updated: NotificationItem;
		try {
			updated = await notificationService.markRead(item.notificationId);
		} catch {
			return null;
		}
		setOverlay(current => ({ ...current, [item.notificationId]: updated.readAt ?? new Date().toISOString() }));
		setServerUnread(count => Math.max(0, count - 1));
		return updated;
	}, []);

	const markAllRead = useCallback(async () => {
		// The API has no bulk endpoint: read every unread id the server lists, a few at a time.
		const unread: NotificationItem[] = [];
		for (let page = 1; page <= 5; page += 1) {
			const result = await notificationService.list(page, 100, true);
			unread.push(...result.items);
			if (page >= result.pagination.totalPages) break;
		}
		const done: Record<string, string> = {};
		for (let start = 0; start < unread.length; start += 5) {
			const settled = await Promise.allSettled(unread.slice(start, start + 5).map(item => notificationService.markRead(item.notificationId)));
			settled.forEach((result, index) => {
				if (result.status === 'fulfilled') done[unread[start + index]!.notificationId] = result.value.readAt ?? new Date().toISOString();
			});
		}
		setOverlay(current => ({ ...current, ...done }));
		await refresh();
	}, [refresh]);

	const latest = useMemo(
		() => items.map(item => (item.readAt === null && overlay[item.notificationId] ? { ...item, readAt: overlay[item.notificationId]! } : item)),
		[items, overlay]
	);

	const value = useMemo<NotificationsContextValue>(
		() => ({ enabled, unreadCount: serverUnread, latest, status, markReadOnOpen, setMarkReadOnOpen, readOverlay: overlay, refresh, markRead, markAllRead }),
		[enabled, serverUnread, latest, status, markReadOnOpen, overlay, refresh, markRead, markAllRead]
	);

	return (
		<NotificationsContext.Provider value={value}>
			{children}
			{enabled ? <NotificationToastViewport toasts={toasts} onDismiss={id => setToasts(current => current.filter(toast => toast.id !== id))} /> : null}
		</NotificationsContext.Provider>
	);
}
