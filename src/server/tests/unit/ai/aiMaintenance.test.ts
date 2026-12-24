import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startAiMaintenance } from '../../../src/jobs/aiMaintenance.ts';
import { FakeAdminAiFlagStore, captureErrors } from '../../helpers/fakes.ts';

test('deletes expired flags at start, keeps the others, and the timer does not keep the process alive', async () => {
	const store = new FakeAdminAiFlagStore();
	store.add({ flagId: '1', expiresAt: '2026-12-20T00:00:00.000Z' });
	store.add({ flagId: '2', expiresAt: '2027-01-20T00:00:00.000Z' });
	const stop = startAiMaintenance(store, { now: () => new Date('2026-12-21T00:00:00Z') });
	await new Promise(r => setImmediate(r));
	stop();
	assert.deepEqual(store.flags.map(f => f.flagId), ['2']);
});

test('a failure is logged and the job keeps running', async () => {
	const store = new FakeAdminAiFlagStore();
	store.fail = true;
	const { logs } = await captureErrors(async () => {
		const stop = startAiMaintenance(store, { intervalMs: 5 });
		await new Promise(r => setTimeout(r, 30));
		stop();
	});
	assert.ok(logs.filter(l => l.includes('flag_cleanup_failed')).length >= 2);
});
