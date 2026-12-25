import type { ActivityAward } from '../repositories/ActivityAwardRepository.ts';

/** Plan the effect on an existing internal credit. The score and its history are retained. */
export function participationCreditEffect(award: ActivityAward, eligible: boolean, previouslyEffective?: boolean) {
	if (award.kind === 'unclaimed') return { kind: 'none' } as const;
	if (award.kind !== 'claimed') return { kind: 'blocked', reason: 'unresolved_provenance' } as const;
	const { scoreId } = award;
	if (award.origin === 'internal_appeal' || eligible === (previouslyEffective ?? !award.invalidated)) return { kind: 'retain', scoreId } as const;
	// The adjustment's approval can be preserved even when its continued score effect is unresolved.
	if (award.hasScoreChanges) return { kind: 'blocked', reason: 'adjustment_reconciliation_required' } as const;
	return { kind: eligible ? 'reactivate' : 'invalidate', scoreId } as const;
}
