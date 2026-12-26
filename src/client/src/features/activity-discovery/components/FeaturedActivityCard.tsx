'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/libs/cn';
import { categoryTheme } from '../config/categoryTheme';
import { deriveActivityStatus, getRelativeTime, placesLeft } from '../lib/card-model';
import { useCategoryLabel } from '../lib/category-label';
import { ActivityCover } from './ActivityCover';
import { ActivityCta } from './ActivityCta';
import { CapacityMeter } from './CapacityMeter';
import { FollowButton } from './FollowButton';
import { ArrowIcon, PinIcon } from './Icons';
import { organizerLine, TitleLink, useDateParts, WhenRow, type CardProps } from './parts';
import { StatusPill } from './StatusPill';

export function FeaturedActivityCard(props: CardProps) {
	const { model, now, href } = props;
	const t = useTranslations('discovery.card');
	const categoryLabel = useCategoryLabel();
	const dates = useDateParts();
	const status = deriveActivityStatus(model, now);
	const relative = getRelativeTime(model, now);
	return (
		<article data-card={model.id} data-featured="true" className="relative flex min-w-0 flex-col overflow-hidden rounded-3xl border border-divider bg-surface shadow-card md:flex-row">
			<ActivityCover category={model.category} gray={false} iconClass="size-64" className="min-h-52 md:min-h-72 md:w-1/3">
				<span className="absolute top-5 left-5 inline-flex min-h-7 items-center rounded-pill bg-surface px-3 text-xs font-bold text-primary">{t('featured')}</span>
				{model.start ? (
					<span className="absolute bottom-5 left-5 flex h-21 w-19 flex-col items-center justify-center rounded-[18px] bg-surface shadow-sm">
						<span className="text-[0.6875rem] font-bold tracking-wider text-text-muted uppercase">{dates.weekday(model.start)}</span>
						<span className="text-[2.125rem] leading-none font-extrabold text-heading">{dates.day(model.start)}</span>
						<span className="text-[0.6875rem] font-bold tracking-wider text-text-muted uppercase">{dates.month(model.start)}</span>
					</span>
				) : null}
			</ActivityCover>
			<div className="flex min-w-0 flex-1 flex-col gap-3 p-6 md:px-8 md:py-7">
				<div className="flex flex-wrap gap-2">
					{model.hasMandatorySessions ? <span className="inline-flex min-h-7 items-center rounded-pill border border-danger/30 bg-danger-surface px-3 text-xs font-bold text-danger">{t('required')}</span> : null}
					<StatusPill status={status} left={placesLeft(model)} className="border border-divider" />
					{relative && relative.key !== 'ended' ? <span className="inline-flex min-h-7 items-center rounded-pill bg-info-surface px-3 text-xs font-bold text-primary">{t(`starts.${relative.key}`, { days: relative.days })}</span> : null}
				</div>
				<span className={cn('text-xs font-bold tracking-wider uppercase', categoryTheme(model.category).ink)}>{model.category ? categoryLabel(model.category) : t('otherCategory')}</span>
				<TitleLink model={model} href={href} className="text-3xl" />
				<p className="text-sm text-text-muted">{organizerLine(model)}</p>
				<div className="w-fit max-w-full"><WhenRow model={model} now={now} withYear /></div>
				<div className="flex items-start gap-2 text-sm text-text">
					<PinIcon className="mt-0.5 size-4 shrink-0 text-primary" />
					<span>{model.location ?? t('locationTba')}</span>
				</div>
				<CapacityMeter model={model} now={now} className="max-w-105" />
				<div className="mt-1 flex flex-wrap items-center gap-3">
					<ActivityCta {...props} className="min-h-12.5 px-7 text-base" arrow={<ArrowIcon className="size-4.5" />} />
					<FollowButton model={model} onFollow={props.onFollow} labelled />
					{props.isStudent ? <Link href={href} className="relative z-10 inline-flex min-h-11 items-center px-2 text-sm font-semibold text-primary underline underline-offset-2">{t('details')}<span className="sr-only">: {model.title}</span></Link> : null}
				</div>
			</div>
		</article>
	);
}
