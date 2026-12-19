'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useContext, useEffect, useRef, useState } from 'react';
import { CheckAllIcon, BellIcon, SlidersIcon } from '@/components/icons/NotificationIcons';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { AuthContext } from '@/features/auth/context/AuthContext';
import { useAsyncResource } from '@/hooks/useAsyncResource';
import { cn } from '@/libs/cn';
import { toUserMessage } from '@/libs/error-messages';
import { SETTINGS_PATH } from '@/libs/route-access';

const NOTIFICATION_SETTINGS = `${SETTINGS_PATH}#notifications`;
import { notificationService } from './notification.service';
import { categoryOf, isUnread, type NotificationCategory } from './notification-kind';
import { NotificationDetail } from './NotificationDetail';
import { NotificationEmptyState } from './NotificationEmptyState';
import { NotificationList } from './NotificationList';
import { useNotifications } from './NotificationsProvider';
import type { NotificationItem } from './types';

const PAGE_SIZE = 20;
const CATEGORIES: Exclude<NotificationCategory, 'all'>[] = ['registrations', 'reminders', 'announcements'];

export function NotificationPanel() {
	const t = useTranslations('notifications');
	const router = useRouter();
	const params = useSearchParams();
	const role = useContext(AuthContext)?.user?.role;
	const store = useNotifications();
	const selectedId = params.get('id');
	const [category, setCategory] = useState<NotificationCategory>('all');
	const [unreadOnly, setUnreadOnly] = useState(false);
	const [markingAll, setMarkingAll] = useState(false);
	const detailRef = useRef<HTMLDivElement>(null);
	const attempted = useRef(new Set<string>());

	const first = useAsyncResource(() => notificationService.list(1, PAGE_SIZE, unreadOnly), [unreadOnly]);
	// Further pages are kept beside the first, tagged with the filter they belong to.
	const [more, setMore] = useState<{ unreadOnly: boolean; items: NotificationItem[]; page: number } | null>(null);
	const [loadingMore, setLoadingMore] = useState(false);
	const [moreFailed, setMoreFailed] = useState(false);
	// Items changed in place (email delivery retried), shown instead of the loaded copy.
	const [patched, setPatched] = useState<Record<string, NotificationItem>>({});
	const extra = more && more.unreadOnly === unreadOnly ? more : null;
	const loadedPage = extra?.page ?? 1;
	const totalPages = first.data?.pagination.totalPages ?? 1;

	const overlay = store?.readOverlay ?? {};
	const all: NotificationItem[] = [...(first.data?.items ?? []), ...(extra?.items ?? [])].map(loaded => patched[loaded.notificationId] ?? loaded).map(item =>
		item.readAt === null && overlay[item.notificationId] ? { ...item, readAt: overlay[item.notificationId]! } : item
	);
	const shown = all.filter(item => category === 'all' || categoryOf(item) === category);
	const selected = (selectedId ? all.find(item => item.notificationId === selectedId) ?? store?.latest.find(item => item.notificationId === selectedId) : null) ?? null;
	const unreadCount = store?.unreadCount ?? first.data?.unreadCount ?? 0;
	const browseHref = role === 'manager' ? '/manager/activity-discovery' : '/student/activities';

	// Opening a notification (from the list, the bell or a shared link) marks it read once.
	const selectedKey = selected?.notificationId;
	const selectedUnread = selected ? isUnread(selected) : false;
	useEffect(() => {
		if (!selected || !selectedUnread || !store?.markReadOnOpen || attempted.current.has(selected.notificationId)) return;
		attempted.current.add(selected.notificationId);
		void store.markRead(selected);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [selectedKey, selectedUnread, store?.markReadOnOpen]);

	function select(item: NotificationItem) {
		router.replace(`/notifications?id=${encodeURIComponent(item.notificationId)}`, { scroll: false });
		if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1023px)').matches) {
			detailRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
		}
	}

	async function loadMore() {
		setLoadingMore(true);
		setMoreFailed(false);
		try {
			const next = await notificationService.list(loadedPage + 1, PAGE_SIZE, unreadOnly);
			setMore({ unreadOnly, items: [...(extra?.items ?? []), ...next.items], page: next.pagination.page });
		} catch {
			setMoreFailed(true);
		} finally {
			setLoadingMore(false);
		}
	}

	async function markAll() {
		if (!store) return;
		setMarkingAll(true);
		try { await store.markAllRead(); } finally { setMarkingAll(false); }
	}

	function pick(next: 'all' | 'unread' | NotificationCategory) {
		if (next === 'all') { setCategory('all'); setUnreadOnly(false); }
		else if (next === 'unread') { setCategory('all'); setUnreadOnly(true); }
		else setCategory(next);
	}

	const pills: { id: 'all' | 'unread' | NotificationCategory; label: string; count?: number; danger?: boolean; active: boolean }[] = [
		{ id: 'all', label: t('tab.all'), count: !unreadOnly && first.data ? first.data.pagination.totalItems : undefined, active: category === 'all' && !unreadOnly },
		{ id: 'unread', label: t('tab.unread'), count: unreadCount, danger: true, active: category === 'all' && unreadOnly },
		...CATEGORIES.map(id => ({ id, label: t(`tab.${id}`), active: category === id }))
	];

	return (
		<div className="flex flex-col gap-2">
			<PageHeader
				title={t('title')}
				description={t('subtitle')}
				actions={
					<>
						<Button type="button" variant="outline" leftIcon={<CheckAllIcon className="size-4" />} isLoading={markingAll} disabled={markingAll || unreadCount === 0} onClick={() => void markAll()}>
							{t('markAllAsRead')}
						</Button>
						<Button href={NOTIFICATION_SETTINGS} variant="outline" leftIcon={<SlidersIcon className="size-4" />}>{t('preferences')}</Button>
					</>
				}
			/>

			<div className="mb-4 flex flex-wrap items-center justify-between gap-3">
				<div role="group" aria-label={t('filters')} className="flex flex-wrap gap-2">
					{pills.map(pill => (
						<button
							key={pill.id}
							type="button"
							aria-pressed={pill.active}
							onClick={() => pick(pill.id)}
							className={cn(
								'inline-flex min-h-11 items-center gap-2 rounded-pill border px-4 text-sm font-semibold transition-colors',
								pill.active ? 'border-primary bg-primary text-on-primary' : 'border-divider bg-surface text-heading hover:bg-surface-muted'
							)}
						>
							{pill.label}
							{pill.count !== undefined && (pill.count > 0 || !pill.danger) ? (
								<span className={cn('rounded-pill px-2 py-0.5 text-xs font-bold', pill.danger ? 'bg-danger text-on-primary' : pill.active ? 'bg-on-primary/20' : 'bg-surface-muted text-text-muted')}>{pill.count}</span>
							) : null}
						</button>
					))}
				</div>
				<Switch label={t('unreadOnly')} checked={unreadOnly} onChange={setUnreadOnly} />
			</div>

			{first.status === 'loading' ? (
				<div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]" role="status" aria-label={t('loading')}>
					<div className="flex flex-col gap-2.5">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-[6.5rem] rounded-card" />)}</div>
					<Skeleton className="hidden h-72 rounded-[1.25rem] lg:block" />
				</div>
			) : null}
			{first.status === 'error' ? (
				<ErrorState title={t('loadFailedTitle')} description={toUserMessage(first.error, 'load')} onRetry={first.retry} />
			) : null}
			{first.status === 'success' && first.data ? (
				all.length === 0 ? (
					<NotificationEmptyState variant={unreadOnly ? 'unread' : 'all'} browseHref={browseHref} />
				) : (
					<div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
						<div className="flex flex-col gap-4">
							{shown.length === 0 ? (
								<p className="rounded-card border border-dashed border-border-strong bg-surface px-4 py-10 text-center text-sm text-text-muted">{t('noneInCategory')}</p>
							) : (
								<NotificationList items={shown} selectedId={selectedId} onSelect={select} />
							)}
							{loadedPage < totalPages ? (
								<div className="flex flex-col items-center gap-2">
									{moreFailed ? <p className="text-sm text-danger" role="alert">{t('loadMoreFailed')}</p> : null}
									<Button type="button" variant="outline" isLoading={loadingMore} disabled={loadingMore} onClick={() => void loadMore()}>{t('loadMore')}</Button>
								</div>
							) : null}
						</div>
						<div ref={detailRef} className="scroll-mt-24 lg:sticky lg:top-22">
							{selected ? (
								<NotificationDetail
									item={selected}
									onChanged={updated => setPatched(current => ({ ...current, [updated.notificationId]: updated }))}
									registrationsHref={role === 'student' ? '/student/registrations' : undefined}
									onMarkRead={store && !store.markReadOnOpen ? () => void store.markRead(selected) : undefined}
								/>
							) : (
								<div className="flex min-h-[260px] flex-col items-center justify-center rounded-[1.25rem] border border-dashed border-border-strong bg-surface px-6 py-10 text-center">
									<span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-info-surface text-primary"><BellIcon className="size-7" /></span>
									<p className="mt-4 text-lg font-bold text-heading">{t('select.title')}</p>
									<p className="mt-1.5 max-w-xs text-sm leading-relaxed text-text-muted">{t('select.description')}</p>
								</div>
							)}
						</div>
					</div>
				)
			) : null}
		</div>
	);
}
