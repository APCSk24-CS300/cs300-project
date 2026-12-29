'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { INTL_TAG, TIME_ZONE } from '@/i18n/config';
import { cn } from '@/libs/cn';
import { formatQuarterName } from '@/libs/semester';
import { getRelativeTime, type ActivityCardModel } from '../lib/card-model';
import { ClockIcon, PinIcon } from './Icons';

/** What every card variant needs. */
export interface CardProps {
	model: ActivityCardModel;
	now: Date;
	href: string;
	/** Registration is a student action; others only look. */
	isStudent: boolean;
	busy: boolean;
	onRegister: () => void;
	onFollow: () => void;
}

export function useDateParts() {
	const locale = useLocale();
	const part = (date: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(INTL_TAG[locale], { timeZone: TIME_ZONE, ...options }).format(date);
	return {
		day: (date: Date) => part(date, { day: 'numeric' }),
		// Vietnamese month names are too long for the date tiles: "T01" to "T12".
		month: (date: Date) => (locale === 'vi' ? `T${new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, month: '2-digit' }).format(date)}` : part(date, { month: 'short' })),
		weekday: (date: Date) => part(date, { weekday: 'short' }),
		when: (date: Date, withYear = false) =>
			`${part(date, { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) })} · ${part(date, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`,
	};
}

export const organizerLine = (model: ActivityCardModel) => [model.organizer, model.term ? formatQuarterName(model.term) : ''].filter(Boolean).join(' · ');

/** The title is the card's link; its ::after stretches it over the whole card. Other controls sit above with z-10. */
export function TitleLink({ model, href, className }: { model: ActivityCardModel; href: string; className?: string }) {
	const t = useTranslations('discovery.card');
	return (
		<>
		<h2 className={cn('min-w-0 break-words font-extrabold leading-snug tracking-tight text-heading', className)}>
			<Link href={href} title={model.title} className="line-clamp-2 outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline focus-visible:after:rounded-[20px] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus-ring">
				{model.title}
			</Link>
		</h2>
		{model.publishedScore && <p className="text-sm text-text-muted">
			{t('potentialPoints', { points: model.publishedScore.basePoints })}
		</p>}
		</>
	);
}

const TONE = { soon: 'text-warning', normal: 'text-primary', past: 'text-text-muted' } as const;

export function WhenRow({ model, now, withYear }: { model: ActivityCardModel; now: Date; withYear?: boolean }) {
	const t = useTranslations('discovery.card');
	const dates = useDateParts();
	const relative = getRelativeTime(model, now);
	return (
		<div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text">
			<ClockIcon className="size-4 shrink-0 text-primary" />
			<span className="font-semibold">{model.start ? dates.when(model.start, withYear) : t('dateTba')}</span>
			{model.sessionCount > 1 ? <span className="rounded-pill bg-info-surface px-2 py-0.5 text-xs font-semibold text-primary">{t('sessions', { count: model.sessionCount })}</span> : null}
			{relative ? <span className={cn('ml-auto text-xs font-bold', TONE[relative.tone])}>{t(`relative.${relative.key}`, { days: relative.days })}</span> : null}
		</div>
	);
}

export function WhereRow({ model }: { model: ActivityCardModel }) {
	const t = useTranslations('discovery.card');
	return (
		<div className="flex min-w-0 items-center gap-2 text-sm text-text">
			<PinIcon className="size-4 shrink-0 text-primary" />
			<span className="min-w-0 truncate" title={model.location ?? undefined}>{model.location ?? t('locationTba')}</span>
			{model.location && model.sessionCount > 1 ? <span className="shrink-0 text-text-muted">{t('more')}</span> : null}
		</div>
	);
}
