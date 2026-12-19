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

/** The activity detail page adds two statuses the cards never show: registration not open yet, and a cancelled activity. */
export type DetailStatusKey = ActivityStatusKey | 'upcoming' | 'cancelled';

interface DetailStatusConfig {
	/** On the dark hero: a light pill with dark words. */
	pill: string;
	dot: string;
	/** On a white card: a tinted pill. */
	tint: string;
}

const tinted = (key: ActivityStatusKey, tint: string): DetailStatusConfig => ({ pill: STATUS_CONFIG[key].pill, dot: STATUS_CONFIG[key].dot, tint });

/** The card look of every shared status, plus the two detail-only ones. Labels are `activityDetail.status.<key>`. */
export const DETAIL_STATUS_CONFIG: Record<DetailStatusKey, DetailStatusConfig> = {
	open: tinted('open', 'bg-success-surface text-success'),
	few: tinted('few', 'bg-warning-surface text-warning'),
	registered: tinted('registered', 'bg-success-surface text-success'),
	waitlisted: tinted('waitlisted', 'border border-warning bg-warning-surface text-warning'),
	pending_approval: tinted('pending_approval', 'border border-warning bg-warning-surface text-warning'),
	full: tinted('full', 'bg-surface-muted text-text-muted'),
	closed: tinted('closed', 'bg-surface-muted text-text-muted'),
	past: tinted('past', 'bg-surface-muted text-text-muted'),
	upcoming: { pill: 'bg-surface text-info', dot: 'bg-info', tint: 'bg-info-surface text-info' },
	cancelled: { pill: 'bg-surface text-danger', dot: 'bg-danger', tint: 'bg-danger-surface text-danger' },
};
