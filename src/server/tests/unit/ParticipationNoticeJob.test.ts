import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { startParticipationNoticeJob } from '../../src/jobs/notificationReminders.ts';

test('verification sweep advances the cursor, cycles, and drains active work without overlapping', async t => {
	t.mock.timers.enable({ apis: ['setInterval'] });
	const calls: (string | null)[] = [];
	const gates: Array<(next: string | null) => void> = [];
	const stop = startParticipationNoticeJob({
		runBatch(after = null, limit) {
			assert.equal(limit, 2);
			calls.push(after);
			return new Promise(resolve => gates.push(next => resolve({ results: [], next })));
		},
	}, 10, 2);
	t.after(stop);
	t.mock.timers.tick(30);
	assert.deepEqual(calls, [null]);
	gates[0]('NEXT');
	await setImmediate();
	t.mock.timers.tick(10);
	assert.deepEqual(calls, [null,'NEXT']);
	gates[1](null);
	await setImmediate();
	t.mock.timers.tick(10);
	assert.deepEqual(calls, [null,'NEXT',null]);
	let stopped = false;
	const drained = stop().then(() => { stopped = true; });
	await setImmediate();
	assert.equal(stopped, false);
	gates[2]('UNVISITED');
	await drained;
	t.mock.timers.tick(30);
	assert.deepEqual(calls, [null,'NEXT',null]);
});
