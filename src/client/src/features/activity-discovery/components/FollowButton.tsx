'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/libs/cn';
import type { ActivityCardModel } from '../lib/card-model';
import { BookmarkIcon } from './Icons';

/** A bookmark toggle. The hit area is at least 44px even where the circle is smaller. */
export function FollowButton({ model, onFollow, className, circle = 'size-10', labelled = false }: { model: ActivityCardModel; onFollow: () => void; className?: string; circle?: string; labelled?: boolean }) {
	const t = useTranslations('discovery.card');
	if (!model.canFollow) return null;
	return (
		<button
			type="button"
			aria-pressed={model.isFollowing}
			aria-label={t(model.isFollowing ? 'followingLabel' : 'followLabel', { title: model.title })}
			disabled={model.followLocked}
			onClick={onFollow}
			className={cn('z-10 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center focus-visible:outline-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-55', labelled ? 'gap-2 rounded-[14px] border-2 px-5 py-2.5 text-sm font-bold' : 'rounded-full', labelled && (model.isFollowing ? 'border-primary bg-primary text-on-primary' : 'border-border-subtle bg-surface text-primary'), className ?? 'relative')}
		>
			{labelled ? (
				<>
					<BookmarkIcon filled={model.isFollowing} className="size-4.5" />
					{t(model.isFollowing ? 'following' : 'follow')}
				</>
			) : (
				<span className={cn('inline-flex items-center justify-center rounded-full shadow-sm', circle, model.isFollowing ? 'bg-primary text-on-primary' : 'border border-border-subtle bg-surface text-primary')}>
					<BookmarkIcon filled={model.isFollowing} className="size-4.5" />
				</span>
			)}
		</button>
	);
}
