'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/libs/cn';
import { categoryTheme } from '../config/categoryTheme';
import { deriveActivityStatus, placesLeft } from '../lib/card-model';
import { useCategoryLabel } from '../lib/category-label';
import { ActivityCover } from './ActivityCover';
import { ActivityCta } from './ActivityCta';
import { CapacityMeter } from './CapacityMeter';
import { FollowButton } from './FollowButton';
import { organizerLine, TitleLink, useDateParts, WhenRow, WhereRow, type CardProps } from './parts';
import { StatusPill } from './StatusPill';

export function ActivityCard(props: CardProps) {
	const { model, now, href } = props;
	const t = useTranslations('discovery.card');
	const categoryLabel = useCategoryLabel();
	const dates = useDateParts();
	const status = deriveActivityStatus(model, now);
	return (
		<article data-card={model.id} className="lift relative flex h-full min-w-0 flex-col overflow-hidden rounded-[20px] border border-divider bg-surface shadow-xs">
			<ActivityCover category={model.category} gray={status === 'past'} className="h-33">
				<StatusPill status={status} left={placesLeft(model)} className="absolute top-3.5 left-3.5" />
				<FollowButton model={model} onFollow={props.onFollow} className="absolute top-2 right-2" />
				<span className="absolute bottom-3 left-3.5 flex h-14.5 w-13.5 flex-col items-center justify-center rounded-[14px] bg-surface shadow-sm">
					{model.start ? (
						<>
							<span className="text-[1.375rem] leading-none font-extrabold text-heading">{dates.day(model.start)}</span>
							<span className="text-[0.6875rem] font-bold tracking-wider text-text-muted uppercase">{dates.month(model.start)}</span>
						</>
					) : (
						<span className="text-sm font-extrabold text-heading">{t('tba')}</span>
					)}
				</span>
			</ActivityCover>
			<div className="flex flex-1 flex-col gap-2.5 px-4.5 py-4">
				<div className="flex flex-wrap items-center gap-2">
					<span className={cn('text-[0.6875rem] font-bold tracking-wider uppercase', categoryTheme(model.category).ink)}>{model.category ? categoryLabel(model.category) : t('otherCategory')}</span>
					{model.hasMandatorySessions ? <span className="inline-flex min-h-5 items-center rounded-pill border border-danger/30 bg-danger-surface px-2 text-[0.6875rem] font-bold text-danger">{t('required')}</span> : null}
				</div>
				<TitleLink model={model} href={href} className="text-lg" />
				<p className="text-[0.8125rem] text-text-muted">{organizerLine(model)}</p>
				<WhenRow model={model} now={now} />
				<WhereRow model={model} />
				<div className="flex-1" />
				<CapacityMeter model={model} now={now} />
				<ActivityCta {...props} className="w-full" />
			</div>
		</article>
	);
}
