'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/libs/cn';
import { STATUS_CONFIG } from '../config/statusConfig';
import { deriveActivityStatus } from '../lib/card-model';
import type { CardProps } from './parts';

const BASE = 'relative z-10 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-center text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring';
const PRIMARY = 'bg-primary text-on-primary shadow-sm hover:bg-primary-dark';
const OUTLINE = 'border-2 border-border-subtle bg-surface text-primary hover:bg-surface-muted';

/** The one action of a card. */
export function ActivityCta({ model, now, href, isStudent, busy, onRegister, className, arrow }: CardProps & { className?: string; arrow?: ReactNode }) {
	const t = useTranslations('discovery.card.cta');
	const status = deriveActivityStatus(model, now);
	const kind = isStudent ? STATUS_CONFIG[status].cta : 'details';

	if (kind === 'details' || kind === 'myRegistration') {
		return (
			<Link href={href} className={cn(BASE, status === 'registered' ? 'border-2 border-success bg-surface text-success' : OUTLINE, className)}>
				{t(kind)}
			</Link>
		);
	}
	if (kind === 'full' && !model.waitlistOpen) {
		return (
			<button type="button" aria-disabled="true" className={cn(BASE, 'cursor-not-allowed bg-surface-muted text-text-muted', className)}>
				{t('full')}
			</button>
		);
	}
	return (
		<button type="button" onClick={onRegister} disabled={busy} aria-busy={busy || undefined} className={cn(BASE, kind === 'full' ? OUTLINE : PRIMARY, 'disabled:opacity-60', className)}>
			{busy ? <span aria-hidden="true" className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" /> : null}
			{t(kind === 'full' ? 'joinWaitlist' : kind)}
			{arrow}
		</button>
	);
}
