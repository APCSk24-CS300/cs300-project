import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagPauseEnd, pauseOf, PAUSE_MS } from '../../../src/ai/limits/CooldownPolicy.ts';

const H = 3_600_000, M = 60_000;
const T0 = Date.parse('2026-12-21T03:00:00Z');

test('3 flags within one hour pause for 24 h from the third', () => {
	const flags = [T0, T0 + 20 * M, T0 + 50 * M];
	assert.equal(flagPauseEnd(flags, T0 + 2 * H), T0 + 50 * M + PAUSE_MS);
	assert.deepEqual(pauseOf(null, flags, T0 + 2 * H), { paused: true, resumesAt: new Date(T0 + 50 * M + PAUSE_MS) });
});

test('exactly one hour between first and third still counts; more than one hour does not', () => {
	assert.notEqual(flagPauseEnd([T0, T0 + 30 * M, T0 + H], T0 + H), null);
	assert.equal(flagPauseEnd([T0, T0 + 30 * M, T0 + H + 1], T0 + H + 1), null);
});

test('two flags never pause; the pause ends after 24 h', () => {
	assert.equal(flagPauseEnd([T0, T0 + M], T0 + 2 * M), null);
	const flags = [T0, T0 + M, T0 + 2 * M];
	assert.equal(pauseOf(null, flags, T0 + 2 * M + PAUSE_MS).paused, false);
	assert.equal(pauseOf(null, flags, T0 + 2 * M + PAUSE_MS - 1).paused, true);
});

test('any 1-hour window counts, in any order; the latest window wins', () => {
	const flags = [T0 + 5 * H + 10 * M, T0, T0 + 5 * H, T0 + 3 * H, T0 + 5 * H + 20 * M];
	assert.equal(flagPauseEnd(flags, T0 + 6 * H), T0 + 5 * H + 20 * M + PAUSE_MS);
});

test('an administrator pause: ai_disabled has no end; cooldown_until in the future pauses until then', () => {
	const quota = { limit5h: null, limitWeek: null, aiDisabled: true, cooldownUntil: null };
	assert.deepEqual(pauseOf(quota, [], T0), { paused: true, resumesAt: null });
	const later = new Date(T0 + 3 * H);
	assert.deepEqual(pauseOf({ ...quota, aiDisabled: false, cooldownUntil: later }, [], T0), { paused: true, resumesAt: later });
	assert.deepEqual(pauseOf({ ...quota, aiDisabled: false, cooldownUntil: new Date(T0 - 1) }, [], T0), { paused: false, resumesAt: null });
});

test('cooldown and flags together: the later end counts', () => {
	const quota = { limit5h: null, limitWeek: null, aiDisabled: false, cooldownUntil: new Date(T0 + 48 * H) };
	assert.deepEqual(pauseOf(quota, [T0, T0 + M, T0 + 2 * M], T0 + 3 * M), { paused: true, resumesAt: new Date(T0 + 48 * H) });
});
