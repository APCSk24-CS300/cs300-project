import assert from 'node:assert/strict';
import { test } from 'node:test';
import { participationCreditEffect } from '../../src/services/ParticipationCredit.ts';

test('credit effects preserve independent origins and the existing identity through requalification', () => {
	const award = { kind: 'claimed', scoreId: '18', registrationId: '1', origin: 'participation', invalidated: false, hasScoreChanges: false } as const;
	assert.deepEqual(participationCreditEffect(award, false), { kind: 'invalidate', scoreId: '18' });
	assert.deepEqual(participationCreditEffect({ ...award, invalidated: true }, true), { kind: 'reactivate', scoreId: '18' });
	assert.deepEqual(participationCreditEffect({ ...award, origin: 'internal_appeal', hasScoreChanges: true }, false),
		{ kind: 'retain', scoreId: '18' });
	assert.deepEqual(participationCreditEffect({ ...award, hasScoreChanges: true }, false),
		{ kind: 'blocked', reason: 'adjustment_reconciliation_required' });
	assert.deepEqual(participationCreditEffect({ kind: 'quarantined', scoreIds: ['18'] }, true),
		{ kind: 'blocked', reason: 'unresolved_provenance' });
});
