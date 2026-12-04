import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET ??= 'db-connection-test-secret';

test('the shared pool has an error listener, so a lost idle connection does not end the process', async () => {
	const { default: db } = await import('../../src/connections/db.ts');
	assert.ok(db.pool.listenerCount('error') >= 1);
	const realError = console.error;
	const seen: unknown[][] = [];
	console.error = (...args: unknown[]) => { seen.push(args); };
	try { db.pool.emit('error', new Error('terminating connection due to administrator command')); } finally { console.error = realError; }
	assert.equal(seen.length, 1);
	await db.pool.end();
});
