'use client';

import { useState } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingState } from '@/components/ui/LoadingState';
import { Pagination } from '@/components/ui/Pagination';
import { PageHeader } from '@/components/layout/PageHeader';
import { useAsyncResource } from '@/hooks/useAsyncResource';
import { toUserMessage } from '@/libs/error-messages';
import { notificationService } from './notification.service';
import { notificationDateTime } from './notification-format';
import { NotificationDetail } from './NotificationDetail';
import type { NotificationItem } from './types';

export function NotificationPanel() {
	const [page, setPage] = useState(1);
	const [unreadOnly, setUnreadOnly] = useState(false);
	const [selected, setSelected] = useState<NotificationItem | null>(null);
	const resource = useAsyncResource(
		() => notificationService.list(page, 20, unreadOnly),
		[page, unreadOnly]
	);

	async function open(item: NotificationItem) {
		setSelected(item);
		if (item.readAt) return;
		try {
			const updated = await notificationService.markRead(item.notificationId);
			setSelected(updated);
			resource.retry();
		} catch {
			setSelected(item);
		}
	}

	return (
		<div className="flex flex-col gap-6">
			<PageHeader
				title="Notifications"
				description="Activity and account updates"
				actions={
					<button
						type="button"
						aria-pressed={unreadOnly}
						onClick={() => { setUnreadOnly(value => !value); setPage(1); setSelected(null); }}
						className="min-h-11 rounded-button border border-divider px-4 text-sm font-semibold text-heading"
					>
						{unreadOnly ? 'Show all' : 'Unread only'}
					</button>
				}
			/>
			{resource.status === 'loading' ? <LoadingState variant="page" label="Loading notifications" /> : null}
			{resource.status === 'error' ? (
				<ErrorState
					title="Notifications could not be loaded"
					description={toUserMessage(resource.error, 'load')}
					onRetry={resource.retry}
				/>
			) : null}
			{resource.status === 'success' && resource.data ? (
				resource.data.items.length === 0 ? (
					<EmptyState title="No notifications" description="New activity and account updates will appear here." />
				) : (
					<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,420px)]">
						<ul className="flex flex-col gap-3" aria-label="Notifications">
							{resource.data.items.map(item => (
								<li key={item.notificationId}>
									<button
										type="button"
										onClick={() => void open(item)}
										className={`w-full rounded-card border p-4 text-left ${item.readAt ? 'border-divider bg-surface' : 'border-primary/40 bg-primary-surface'}`}
									>
										<span className="block text-sm font-semibold text-heading">{item.message}</span>
										<span className="mt-1 block text-xs text-text-muted">{notificationDateTime(item.createdAt)} · {item.readAt ? 'Read' : 'Unread'}</span>
									</button>
								</li>
							))}
						</ul>
						<div>
							{selected ? (
								<NotificationDetail item={selected} onChanged={(updated) => setSelected(updated)} />
							) : (
								<EmptyState className="min-h-[260px]" title="Select a notification" description="Open a notification to view its status and related context." />
							)}
						</div>
						{resource.data.pagination.totalPages > 1 ? (
							<Pagination
								page={resource.data.pagination.page}
								totalPages={resource.data.pagination.totalPages}
								onPageChange={setPage}
							/>
						) : null}
					</div>
				)
			) : null}
		</div>
	);
}
