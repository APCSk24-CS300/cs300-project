'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/libs/cn';
import { categoryTheme, GRAY_FILL } from '../config/categoryTheme';
import { deriveActivityStatus, placesLeft } from '../lib/card-model';
import { useCategoryLabel } from '../lib/category-label';
import { ActivityCta } from './ActivityCta';
import { CapacityMeter } from './CapacityMeter';
import { FollowButton } from './FollowButton';
import { organizerLine, TitleLink, useDateParts, WhenRow, WhereRow, type CardProps } from './parts';
import { StatusPill } from './StatusPill';

/** A row: `list` on wider screens, `compact` on phones. */
export function ActivityRow({ variant, ...props }: CardProps & { variant: 'list' | 'compact' }) {
	const { model, now, href } = props;
	const t = useTranslations('discovery.card');
	const categoryLabel = useCategoryLabel();
	const dates = useDateParts();
	const status = deriveActivityStatus(model, now);
	const theme = categoryTheme(model.category);
	const compact = variant === 'compact';
	const fill = status === 'past' || status === 'closed' ? GRAY_FILL : theme.tile;

	const tile = (
		<div className={cn('flex shrink-0 flex-col items-center justify-center text-on-primary', fill, compact ? 'h-18 w-16 self-start rounded-[14px]' : 'w-30 self-stretch')}>
			{model.start ? (
				<>
					<span className="text-[0.6875rem] font-bold tracking-wider uppercase">{dates.weekday(model.start)}</span>
					<span className={cn('leading-none font-extrabold', compact ? 'text-2xl' : 'text-4xl')}>{dates.day(model.start)}</span>
					<span className="text-[0.6875rem] font-bold tracking-wider uppercase">{dates.month(model.start)}</span>
				</>
			) : (
				<span className="text-sm font-extrabold">{t('tba')}</span>
			)}
		</div>
	);
	const kicker = <span className={cn('min-w-0 truncate text-[0.6875rem] font-bold tracking-wider uppercase', theme.ink)}>{model.category ? categoryLabel(model.category) : t('otherCategory')}</span>;

	if (compact) {
		return (
			<article data-card={model.id} className="relative flex min-w-0 gap-3 rounded-[20px] border border-divider bg-surface p-3 shadow-xs">
				{tile}
				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<div className="flex items-center justify-between gap-2">
						{kicker}
						<FollowButton model={model} onFollow={props.onFollow} circle="size-8" className="relative -my-2" />
					</div>
					<TitleLink model={model} href={href} className="text-base" />
					<WhenRow model={model} now={now} />
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-1.5">
							{model.hasMandatorySessions ? <span className="inline-flex min-h-5 items-center rounded-pill border border-danger/30 bg-danger-surface px-2 text-[0.6875rem] font-bold text-danger">{t('required')}</span> : null}
							<StatusPill status={status} left={placesLeft(model)} />
						</div>
						<ActivityCta {...props} className="px-3 text-xs" />
					</div>
				</div>
			</article>
		);
	}
	return (
		<article data-card={model.id} className="lift relative flex min-w-0 overflow-hidden rounded-[20px] border border-divider bg-surface shadow-xs">
			{tile}
			<div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-3 p-4">
				<div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1.5">
					<div className="flex flex-wrap items-center gap-2">
						{kicker}
						{model.hasMandatorySessions ? <span className="inline-flex min-h-6 items-center rounded-pill border border-danger/30 bg-danger-surface px-2.5 text-xs font-bold text-danger">{t('required')}</span> : null}
						<StatusPill status={status} left={placesLeft(model)} />
					</div>
					<TitleLink model={model} href={href} className="text-[1.1875rem]" />
					<div className="w-fit max-w-full"><WhenRow model={model} now={now} /></div>
					<WhereRow model={model} />
					<p className="text-[0.8125rem] text-text-muted">{organizerLine(model)}</p>
				</div>
				<div className="flex flex-wrap items-center gap-3">
					<CapacityMeter model={model} now={now} className="w-42.5" />
					<ActivityCta {...props} className="min-w-32.5" />
					<FollowButton model={model} onFollow={props.onFollow} circle="size-11.5" />
				</div>
			</div>
		</article>
	);
}
