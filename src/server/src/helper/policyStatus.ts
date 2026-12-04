import type { PolicyStatus } from '../types/AdminConfig.ts';

export interface PolicyTimes {
	id: string,
	criterionId: string,
	semesterId: string,
	/** When the version takes effect for new awards. */
	activationAt: Date,
	/** When an administrator activated it; null while it is a draft. */
	activatedAt: Date | null
}

/**
 * The status of a scoring policy version, derived and never stored (data-model.md):
 * <code>draft</code> = not activated; <code>scheduled</code> = activated with an effective time in the future;
 * <code>active</code> = the latest activated version of its criterion and semester whose effective time has passed;
 * <code>superseded</code> = activated, effective, and a later such version exists.
 * Activating a version never changes awards already made: they keep the version they were made under.
 *
 * @example <caption>Usage</caption>
 * policyStatus(row, allRowsOfTheSameCriterion, new Date());
 */
export function policyStatus(row: PolicyTimes, siblings: PolicyTimes[], now: Date): PolicyStatus {
	if (row.activatedAt === null) return 'draft';
	if (row.activationAt.getTime() > now.getTime()) return 'scheduled';
	const latest = siblings
		.filter(s => s.criterionId === row.criterionId && s.semesterId === row.semesterId && s.activatedAt !== null && s.activationAt.getTime() <= now.getTime())
		.sort((a, b) => b.activationAt.getTime() - a.activationAt.getTime() || Number(b.id) - Number(a.id))[0];
	return latest && latest.id === row.id ? 'active' : 'superseded';
}
