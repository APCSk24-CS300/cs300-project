import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HistorySigner } from '../../src/ai/history/HistorySigner.ts';

test('HistorySigner binds exact text and user id and rejects malformed signatures', () => {
 const signer = new HistorySigner('test-secret');
 const signature = signer.sign('user-a', 'reply');
 assert.equal(signer.verify('user-a', 'reply', signature), true);
 assert.equal(signer.verify('user-b', 'reply', signature), false);
 assert.equal(signer.verify('user-a', 'reply!', signature), false);
 assert.equal(signer.verify('user-a', ' reply', signature), false);
 for (const value of [undefined, null, 4, '', 'x'.repeat(101)]) assert.equal(signer.verify('user-a', 'reply', value), false);
});
