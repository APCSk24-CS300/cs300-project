import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barsOf, fullBar, FIVE_HOURS_MS, UsageBars, weekWindow } from '../../../src/ai/limits/UsageBars.ts';
import { FakeUsageWindowStore } from '../../helpers/fakes.ts';

const H = 3_600_000;
const LIMITS = { h5: 1000, week: 5000 };

test('the week starts Monday 00:00 Asia/Saigon (Sunday 17:00 UTC) and lasts 7 days', () => {
	const monday = { start: new Date('2026-12-20T17:00:00Z'), end: new Date('2026-12-27T17:00:00Z') };
	assert.deepEqual(weekWindow(Date.parse('2026-12-21T03:00:00Z')), monday);          // Monday 10:00 in Vietnam
	assert.deepEqual(weekWindow(Date.parse('2026-12-20T17:00:00Z')), monday);          // Monday 00:00 exactly
	assert.deepEqual(weekWindow(Date.parse('2026-12-27T16:59:59.999Z')), monday);      // Sunday 23:59:59 in Vietnam
	assert.deepEqual(weekWindow(Date.parse('2026-12-20T16:59:59.999Z')),              // one ms before: the week before
		{ start: new Date('2026-12-13T17:00:00Z'), end: new Date('2026-12-20T17:00:00Z') });
	assert.deepEqual(weekWindow(Date.parse('2026-12-26T20:00:00Z')).start, monday.start); // Sunday 03:00 in Vietnam
});

test('no rows: both bars empty, 5-hour bar has no reset time, weekly resets next Monday', () => {
	const now = Date.parse('2026-12-21T03:00:00Z');
	assert.deepEqual(barsOf([], LIMITS, now), {
		'5h': { used: 0, limit: 1000, resetsAt: null },
		week: { used: 0, limit: 5000, resetsAt: new Date('2026-12-27T17:00:00Z') }
	});
});

test('the 5-hour window starts at the first question and ends 5 h later; the next question starts a new one', async () => {
	let now = Date.parse('2026-12-21T03:00:00Z');
	const store = new FakeUsageWindowStore();
	const bars = new UsageBars(store, () => now);
	await bars.charge('u1', 600);
	assert.deepEqual((await bars.status('u1', LIMITS))['5h'], { used: 600, limit: 1000, resetsAt: new Date(now + FIVE_HOURS_MS) });
	const firstEnd = now + FIVE_HOURS_MS;
	now += 2 * H;
	await bars.charge('u1', 500);
	const s = await bars.status('u1', LIMITS);
	assert.deepEqual(s['5h'], { used: 1100, limit: 1000, resetsAt: new Date(firstEnd) });
	assert.equal(fullBar(s), '5h');
	now = firstEnd;                                    // window over: empty bar, no reset time
	assert.deepEqual((await bars.status('u1', LIMITS))['5h'], { used: 0, limit: 1000, resetsAt: null });
	await bars.charge('u1', 100);                      // new window from this question
	assert.deepEqual((await bars.status('u1', LIMITS))['5h'], { used: 100, limit: 1000, resetsAt: new Date(now + FIVE_HOURS_MS) });
	assert.equal(store.rows.u1.find(r => r.windowType === '5h')!.requests, 1);
	assert.equal((await bars.status('u1', LIMITS)).week.used, 1200);
});

test('the weekly bar resets at Monday 00:00 Asia/Saigon', async () => {
	let now = Date.parse('2026-12-27T16:00:00Z');      // Sunday 23:00 in Vietnam
	const bars = new UsageBars(new FakeUsageWindowStore(), () => now);
	await bars.charge('u1', 4000);
	assert.equal((await bars.status('u1', LIMITS)).week.used, 4000);
	now = Date.parse('2026-12-27T17:00:00Z');          // Monday 00:00
	const s = await bars.status('u1', LIMITS);
	assert.deepEqual(s.week, { used: 0, limit: 5000, resetsAt: new Date('2027-01-03T17:00:00Z') });
	await bars.charge('u1', 10);
	assert.equal((await bars.status('u1', LIMITS)).week.used, 10);
});

test('a bar is full when used reaches the limit; 5-hour is reported before weekly', () => {
	const bar = (used: number, limit: number) => ({ used, limit, resetsAt: null });
	assert.equal(fullBar({ '5h': bar(999, 1000), week: bar(10, 5000) }), null);
	assert.equal(fullBar({ '5h': bar(1000, 1000), week: bar(5000, 5000) }), '5h');
	assert.equal(fullBar({ '5h': bar(0, 1000), week: bar(5000, 5000) }), 'week');
	assert.equal(fullBar({ '5h': bar(0, 0), week: bar(0, 5000) }), '5h');
});

test('charge sends whole, non-negative units and both windows', async () => {
	const now = Date.parse('2026-12-21T03:00:00Z');
	const store = new FakeUsageWindowStore();
	await new UsageBars(store, () => now).charge('u1', -5.4);
	assert.deepEqual(store.charges[0].charge, {
		now: new Date(now), units: 0, fiveHourEnd: new Date(now + FIVE_HOURS_MS),
		weekStart: new Date('2026-12-20T17:00:00Z'), weekEnd: new Date('2026-12-27T17:00:00Z')
	});
});
