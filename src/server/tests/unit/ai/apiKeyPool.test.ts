import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiKeyPool, readBackupKeys, retryDelayOf } from '../../../src/clients/apiKeyPool.ts';

test('backup keys are read as _0, _1, _2 ... in number order, then the old single name; blanks are skipped', () => {
	const keys = readBackupKeys({
		GEMINI_API_KEY: 'main',
		GEMINI_BACKUP_API_KEY_10: 'k10',
		GEMINI_BACKUP_API_KEY_2: 'k2',
		GEMINI_BACKUP_API_KEY_0: ' k0 ',
		GEMINI_BACKUP_API_KEY_1: '',
		GEMINI_BACKUP_API_KEY: 'legacy',
		GEMINI_BACKUP_API_KEY_X: 'not a number'
	});
	assert.deepEqual(keys, ['k0', 'k2', 'k10', 'legacy']);
	assert.deepEqual(readBackupKeys({}), []);
});

test('the pool keeps configured order, drops blanks and duplicates', () => {
	const pool = new ApiKeyPool(['main', undefined, 'b0', '', 'b1', 'b0']);
	assert.equal(pool.size, 3);
	assert.deepEqual(pool.order(), ['main', 'b0', 'b1']);
	assert.equal(pool.label('b1'), 'key 3 of 3');
});

test('a limited key goes to the back until its wait is over, then the main key is first again', () => {
	let t = 0;
	const pool = new ApiKeyPool(['main', 'b0', 'b1', 'b2'], () => t);
	pool.markLimited('main');
	assert.deepEqual(pool.order(), ['b0', 'b1', 'b2', 'main']);
	t = 10_000;
	pool.markLimited('b0');
	assert.deepEqual(pool.order(), ['b1', 'b2', 'main', 'b0'], 'limited keys: the one that frees up soonest first');
	t = 60_000;
	assert.deepEqual(pool.order(), ['main', 'b1', 'b2', 'b0']);
	t = 70_000;
	assert.deepEqual(pool.order(), ['main', 'b0', 'b1', 'b2']);
});

test('the wait doubles while a key keeps returning 429, is capped at an hour, and resets after an answer', () => {
	let t = 0;
	const pool = new ApiKeyPool(['main', 'b0'], () => t);
	const waitAfterLimit = () => {
		pool.markLimited('main');
		const start = t;
		while (pool.order()[0] !== 'main') t += 1_000;
		const wait = t - start;
		return wait;
	};
	assert.equal(waitAfterLimit(), 60_000);
	assert.equal(waitAfterLimit(), 120_000);
	assert.equal(waitAfterLimit(), 240_000);
	for (let i = 0; i < 5; i++) waitAfterLimit();
	assert.equal(waitAfterLimit(), 3_600_000);
	pool.markOk('main');
	assert.equal(waitAfterLimit(), 60_000);
});

test('the wait Google asks for is used when it is longer than the backoff', () => {
	let t = 0;
	const pool = new ApiKeyPool(['main', 'b0'], () => t);
	pool.markLimited('main', 90);
	t = 89_000;
	assert.equal(pool.order()[0], 'b0');
	t = 90_000;
	assert.equal(pool.order()[0], 'main');
});

test('retryDelayOf reads RetryInfo.retryDelay from a 429 body', () => {
	assert.equal(retryDelayOf('{"retryDelay": "32.4s"}'), 33);
	assert.equal(retryDelayOf('no delay'), undefined);
});
