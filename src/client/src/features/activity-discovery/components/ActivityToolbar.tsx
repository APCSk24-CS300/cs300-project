'use client';

import type { FormEvent, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SwitchControl } from '@/components/ui/Switch';
import { cn } from '@/libs/cn';
import { categoryTheme } from '../config/categoryTheme';
import { FilterIcon, SearchIcon } from './Icons';

export type QuickFilter = '' | 'open' | 'week' | 'following' | 'registered';

export interface ActivityToolbarProps {
	query: string;
	onQueryChange: (value: string) => void;
	onSubmit: () => void;
	onClear: () => void;
	/** The advanced filter fields. */
	fields: ReactNode;
	filtersOpen: boolean;
	onFiltersOpenChange: (open: boolean) => void;
	phone: boolean;
	view: 'grid' | 'list';
	onViewChange: (view: 'grid' | 'list') => void;
	hideClosed: boolean;
	onHideClosedChange: (value: boolean) => void;
	quick: QuickFilter;
	onQuickChange: (quick: QuickFilter) => void;
	category: string;
	categories: string[];
	onCategoryChange: (category: string) => void;
	onShowAll: () => void;
	isStudent: boolean;
}

const chip = (active: boolean) =>
	cn('inline-flex min-h-11 shrink-0 items-center gap-2 rounded-pill border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring sm:min-h-9', active ? 'border-transparent bg-primary text-on-primary' : 'border-divider bg-surface text-text hover:bg-surface-muted');

export function ActivityToolbar(props: ActivityToolbarProps) {
	const t = useTranslations('discovery');
	const submit = (event: FormEvent) => {
		event.preventDefault();
		props.onSubmit();
	};
	const actions = (
		<div className="mt-4 flex flex-wrap gap-2">
			<Button type="submit" size="sm" variant="activity">{t('apply')}</Button>
			<Button type="button" size="sm" variant="activity" onClick={props.onClear}>{t('clear')}</Button>
		</div>
	);
	// Following and Registered are about the student's own activities.
	const quicks = ['open', 'week', ...(props.isStudent ? (['following', 'registered'] as const) : [])] as const;

	return (
		<div className="space-y-3">
			<form onSubmit={submit} aria-label={t('filters')} className="space-y-3">
				<div className="flex flex-wrap items-center gap-3">
					<div className="relative min-w-0 flex-[1_1_12rem]">
						<SearchIcon className="pointer-events-none absolute top-3.5 left-4 size-4.5 text-text-muted" />
						<input type="search" aria-label={t('search')} placeholder={t('search')} value={props.query} onChange={event => props.onQueryChange(event.target.value)} className="h-12 w-full rounded-[14px] border border-border bg-surface pr-4 pl-11 text-sm text-text" />
					</div>
					<button type="button" aria-expanded={props.filtersOpen} onClick={() => props.onFiltersOpenChange(!props.filtersOpen)} className="inline-flex h-12 min-w-11 items-center justify-center gap-2 rounded-[14px] border border-border bg-surface px-3 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-focus-ring sm:px-4">
						<FilterIcon className="size-4.5" />
						<span className="max-sm:sr-only">{t('card.filtersButton')}</span>
					</button>
					<span className="flex items-center gap-1 text-sm font-medium text-heading">
						<span aria-hidden="true">{t('card.hideClosedShort')}</span>
						<SwitchControl checked={props.hideClosed} onChange={props.onHideClosedChange} label={t('hideClosed')} />
					</span>
					{props.phone ? null : (
						<div role="group" aria-label={t('view')} className="flex gap-0.5 rounded-[14px] border border-divider bg-surface p-1">
							{(['grid', 'list'] as const).map(view => (
								<button key={view} type="button" aria-pressed={props.view === view} onClick={() => props.onViewChange(view)} className={cn('min-h-9 rounded-[10px] px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-focus-ring', props.view === view ? 'bg-primary text-on-primary' : 'text-text hover:bg-surface-muted')}>
									{t(view)}
								</button>
							))}
						</div>
					)}
				</div>
				{props.filtersOpen && !props.phone ? (
					<div className="rounded-card border border-divider bg-surface p-5 shadow-xs">
						{props.fields}
						{actions}
					</div>
				) : null}
			</form>
			{props.phone ? (
				<Dialog open={props.filtersOpen} title={t('card.filtersButton')} onClose={() => props.onFiltersOpenChange(false)} className="max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none">
					<form onSubmit={submit}>
						{props.fields}
						{actions}
					</form>
				</Dialog>
			) : null}
			<div role="group" aria-label={t('card.quickFilters')} className="flex gap-2 max-sm:overflow-x-auto max-sm:pb-1 sm:flex-wrap">
				<button type="button" aria-pressed={!props.quick && !props.category} onClick={props.onShowAll} className={chip(!props.quick && !props.category)}>{t('card.chip.all')}</button>
				{quicks.map(quick => (
					<button key={quick} type="button" aria-pressed={props.quick === quick} onClick={() => props.onQuickChange(props.quick === quick ? '' : quick)} className={chip(props.quick === quick)}>{t(`card.chip.${quick}`)}</button>
				))}
				{props.categories.map(category => (
					<button key={category} type="button" aria-pressed={props.category === category} onClick={() => props.onCategoryChange(props.category === category ? '' : category)} className={chip(props.category === category)}>
						<span aria-hidden="true" className={cn('size-2.5 rounded-full', categoryTheme(category).dot)} />
						{category}
					</button>
				))}
			</div>
		</div>
	);
}
