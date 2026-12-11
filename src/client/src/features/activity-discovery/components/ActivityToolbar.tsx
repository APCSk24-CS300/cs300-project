'use client';

import type { FormEvent, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SwitchControl } from '@/components/ui/Switch';
import { cn } from '@/libs/cn';
import { FilterIcon, GridIcon, ListIcon, SearchIcon } from './Icons';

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
}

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

	return (
		<div className="space-y-3">
			<form onSubmit={submit} aria-label={t('filters')} className="space-y-3">
				<div className="flex flex-wrap items-center gap-3">
					{/* The input and its Search button are one control; Enter in the input does the same. */}
					<div className="flex min-w-0 flex-[1_1_12rem]">
						<input type="search" aria-label={t('search')} placeholder={t('search')} value={props.query} onChange={event => props.onQueryChange(event.target.value)} className="h-12 min-w-0 flex-1 rounded-l-[14px] border border-r-0 border-border bg-surface px-4 text-sm text-text focus-visible:relative focus-visible:z-10" />
						<button type="submit" className="inline-flex h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-r-[14px] bg-primary px-3.5 text-sm font-semibold text-on-primary hover:bg-primary-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring sm:px-5">
							<SearchIcon className="size-4.5" />
							<span className="max-sm:sr-only">{t('searchButton')}</span>
						</button>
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
							{(['grid', 'list'] as const).map(view => {
								const ViewIcon = view === 'grid' ? GridIcon : ListIcon;
								return (
									<button key={view} type="button" aria-pressed={props.view === view} aria-label={t(view)} title={t(view)} onClick={() => props.onViewChange(view)} className={cn('inline-flex size-10 items-center justify-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-focus-ring', props.view === view ? 'bg-primary text-on-primary' : 'text-text-muted hover:bg-surface-muted')}>
										<ViewIcon className="size-4.5" />
									</button>
								);
							})}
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
		</div>
	);
}
