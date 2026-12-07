'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/libs/cn';
import { STATUS_CONFIG } from '../config/statusConfig';
import type { ActivityStatusKey } from '../lib/card-model';

/** Status as a dot and words. "Few places" says how many are left. */
export function StatusPill({ status, left, className }: { status: ActivityStatusKey; left: number | null; className?: string }) {
	const t = useTranslations('discovery.card.status');
	return (
		<span className={cn('inline-flex min-h-7 w-fit shrink-0 items-center gap-1.5 rounded-pill px-3 text-xs font-bold', STATUS_CONFIG[status].pill, className)}>
			<span aria-hidden="true" className={cn('size-1.5 rounded-full', STATUS_CONFIG[status].dot)} />
			{t(status, { count: left ?? 0 })}
		</span>
	);
}
