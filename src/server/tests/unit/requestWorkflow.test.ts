import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestFingerprint, requestIsTerminal } from '../../src/repositories/RequestWorkflowRepository.ts';

test('semantic fingerprints normalize object property order and preserve meaningful changes', () => {
	assert.equal(requestFingerprint({ action: 'edit', body: { a: 1, b: 2 } }),
		requestFingerprint({ body: { b: 2, a: 1 }, action: 'edit' }));
	assert.notEqual(requestFingerprint({ version: 1, handles: ['a'] }), requestFingerprint({ version: 2, handles: ['a'] }));
	assert.notEqual(requestFingerprint({ promptId: '1' }), requestFingerprint({ promptId: '2' }));
});

test('only the three final request states close transitions', () => {
	for (const status of ['approved', 'rejected', 'withdrawn'] as const) assert.equal(requestIsTerminal(status), true);
	for (const status of ['pending_assignment', 'pending_review', 'under_review', 'additional_information_required'] as const) {
		assert.equal(requestIsTerminal(status), false);
	}
});
