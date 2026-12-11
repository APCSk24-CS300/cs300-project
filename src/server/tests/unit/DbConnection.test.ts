import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET ??= 'db-connection-test-secret';

test('shared database pool attaches an error listener so dropped idle connections log without crashing the server', async () => {
	const { default: db } = await import('../../src/connections/db.ts');
	assert.ok(db.pool.listenerCount('error') >= 1);
	const realError = console.error;
	const seen: unknown[][] = [];
	const simulatedError = new Error('terminating connection due to administrator command');
	console.error = (...args: unknown[]) => { seen.push(args); };
	try { db.pool.emit('error', simulatedError); } finally { console.error = realError; }
	assert.equal(seen.length, 1);
	assert.ok(seen[0]?.some((arg) => arg === simulatedError || String(arg).includes('terminating connection')));
	await db.pool.end();
});
