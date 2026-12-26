'use client';

import { useTranslations } from 'next-intl';
import type { Scope } from '../lib/filters';

/** Offers "Clear filters" whenever the current view differs from the defaults. */
export function ActiveFiltersSummary({ canClear, onClear }: { count: number; hasMore: boolean; scope: Scope; category: string; canClear: boolean; onClear: () => void }) {
	const t = useTranslations('discovery');
	if (!canClear) return null;
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-muted">
			<button type="button" onClick={onClear} className="inline-flex min-h-8 items-center font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-focus-ring">
				{t('clearFilters')}
			</button>
		</div>
	);
}
