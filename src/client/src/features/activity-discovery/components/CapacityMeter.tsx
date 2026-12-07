'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/libs/cn';
import { capacityInfo, type ActivityCardModel, type CapacityTone } from '../lib/card-model';

const TEXT: Record<CapacityTone, string> = { primary: 'text-text', warning: 'text-warning', neutral: 'text-text-muted', success: 'text-success' };
const BAR: Record<CapacityTone, string> = { primary: 'bg-primary', warning: 'bg-accent-gold', neutral: 'bg-text-muted', success: 'bg-success' };

export function CapacityMeter({ model, now, className }: { model: ActivityCardModel; now: Date; className?: string }) {
	const t = useTranslations('discovery.card.capacity');
	const info = capacityInfo(model, now);
	return (
		<div className={cn('flex flex-col gap-1.5', className)}>
			<span className={cn('text-sm font-bold', TEXT[info.tone])}>{t(info.text, { left: info.left ?? 0, capacity: info.capacity ?? 0, registered: info.registered })}</span>
			{info.percent === null ? null : (
				// The words above carry the numbers; the bar only repeats them.
				<span aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-pill bg-surface-muted">
					<span className={BAR[info.tone]} style={{ width: `${info.percent}%` }} />
				</span>
			)}
		</div>
	);
}
