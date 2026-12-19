'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { CheckIcon } from '@/components/icons/NavIcons';
import { cn } from '@/libs/cn';
import { categoryTheme } from '../config/categoryTheme';
import { toggleCategory } from '../lib/filters';

/** How many chips the desktop row shows before "More" (about two lines); every category is also in the Filters panel. */
export const VISIBLE_CATEGORIES = 8;

/**
 * The optional category: outlined chips with the category dot. The selected chip takes the category tint, ink and border plus a check
 * mark (never colour alone); tapping it again clears the category, so there is no "All" chip. One sideways-scrolling line on a phone.
 */
export function CategoryChips({
	categories,
	value,
	onChange,
	phone,
	onMore,
}: {
	categories: string[];
	value: string;
	onChange: (category: string) => void;
	phone: boolean;
	/** Opens the Filters panel, which lists every category. */
	onMore: () => void;
}) {
	const t = useTranslations('discovery.card');
	const labelId = useId();
	if (categories.length === 0) return null;
	let shown = phone ? categories : categories.slice(0, VISIBLE_CATEGORIES);
	// The selected category always stays visible.
	if (value && !shown.includes(value)) shown = [...shown.slice(0, VISIBLE_CATEGORIES - 1), value];
	const hidden = categories.length - shown.length;
	return (
		<div className="flex min-w-0 items-start gap-3">
			<span id={labelId} className="shrink-0 pt-3 text-xs font-bold tracking-wider text-text-muted uppercase sm:pt-2">
				{t('categoryLabel')}
			</span>
			<div role="group" aria-labelledby={labelId} className={cn('flex min-w-0 gap-2', phone ? 'overflow-x-auto pb-1 [scrollbar-width:none]' : 'flex-wrap')}>
				{shown.map((category) => {
					const theme = categoryTheme(category);
					const selected = value === category;
					return (
						<button
							key={category}
							type="button"
							aria-pressed={selected}
							onClick={() => onChange(toggleCategory(value, category))}
							className={cn(
								'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-pill border px-3.5 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring sm:min-h-9',
								selected ? cn(theme.tint, theme.ink) : 'border-border-subtle bg-surface text-text hover:bg-surface-muted',
							)}
						>
							{selected ? <CheckIcon className="size-3.5 shrink-0" /> : <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-full', theme.dot)} />}
							{category}
						</button>
					);
				})}
				{hidden > 0 ? (
					<button type="button" onClick={onMore} className="inline-flex min-h-11 shrink-0 items-center rounded-pill px-3 text-sm font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-focus-ring sm:min-h-9">
						{t('moreCategories', { count: hidden })}
					</button>
				) : null}
			</div>
		</div>
	);
}
