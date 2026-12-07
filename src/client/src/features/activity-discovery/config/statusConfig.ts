import type { ActivityStatusKey } from '../lib/card-model';

export type CtaKind = 'register' | 'registerNow' | 'myRegistration' | 'full' | 'details';

interface StatusConfig {
	pill: string;
	dot: string;
	cta: CtaKind;
}

const gray = { pill: 'bg-surface-muted text-text-muted', dot: 'bg-text-muted' };
const waiting = { pill: 'border border-warning bg-surface text-warning', dot: 'bg-warning' };

/** The look and the one action of each status. Labels are `discovery.card.status.<key>`. */
export const STATUS_CONFIG: Record<ActivityStatusKey, StatusConfig> = {
	open: { pill: 'bg-surface text-success', dot: 'bg-success', cta: 'register' },
	few: { pill: 'bg-warning-surface text-warning', dot: 'bg-accent-gold', cta: 'registerNow' },
	registered: { pill: 'bg-success-surface text-success', dot: 'bg-success', cta: 'myRegistration' },
	waitlisted: { ...waiting, cta: 'myRegistration' },
	pending_approval: { ...waiting, cta: 'myRegistration' },
	full: { ...gray, cta: 'full' },
	closed: { ...gray, cta: 'details' },
	past: { ...gray, cta: 'details' },
};
