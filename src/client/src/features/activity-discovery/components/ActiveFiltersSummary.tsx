'use client';

import { useTranslations } from 'next-intl';
import type { Scope } from '../lib/filters';

/** "{n} activities · {scope}{ · category} · Sorted by soonest", with "Clear filters" when anything differs from the defaults. */
export function ActiveFiltersSummary({ count, hasMore, scope, category, canClear, onClear }: { count: number; hasMore: boolean; scope: Scope; category: string; canClear: boolean; onClear: () => void }) {
	const t = useTranslations('discovery');
	const parts = [t(hasMore ? 'countMore' : 'count', { count: String(count) }), t(`card.chip.${scope || 'all'}`), category, t('card.sorted')].filter(Boolean);
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-muted">
			<p className="m-0">{parts.join(' · ')}</p>
			{canClear ? (
				<button type="button" onClick={onClear} className="inline-flex min-h-8 items-center font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-focus-ring">
					{t('clearFilters')}
				</button>
			) : null}
		</div>
	);
}
