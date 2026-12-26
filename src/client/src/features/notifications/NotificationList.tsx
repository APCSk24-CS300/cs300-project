'use client';

import { useTranslations } from 'next-intl';
import { groupOf, type DateGroup } from './notification-kind';
import { NotificationRow } from './NotificationItem';
import type { NotificationItem } from './types';

const ORDER: DateGroup[] = ['today', 'yesterday', 'earlier'];

/** The inbox grouped by day (school time zone): Today, Yesterday, Earlier. */
export function NotificationList({ items, selectedId, onSelect }: { items: NotificationItem[]; selectedId: string | null; onSelect: (item: NotificationItem) => void }) {
	const t = useTranslations('notifications');
	const groups = new Map<DateGroup, NotificationItem[]>();
	for (const item of items) {
		const key = groupOf(item.createdAt);
		groups.set(key, [...(groups.get(key) ?? []), item]);
	}
	return (
		<div className="flex flex-col gap-3">
			{ORDER.filter(key => groups.has(key)).map(key => (
				<section key={key} aria-labelledby={`notification-group-${key}`}>
					<h2 id={`notification-group-${key}`} className="mb-1.5 px-1 text-[0.6875rem] font-bold uppercase tracking-wider text-text-muted">{t(`group.${key}`)}</h2>
					<ul className="flex flex-col gap-1.5">
						{groups.get(key)!.map(item => (
							<li key={item.notificationId}>
								<NotificationRow item={item} selected={item.notificationId === selectedId} onSelect={onSelect} />
							</li>
						))}
					</ul>
				</section>
			))}
		</div>
	);
}
