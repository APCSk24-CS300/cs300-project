import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UsageLogger, argumentsForLog, estimateCostUsd } from '../../../src/ai/logging/UsageLogger.ts';
import type { UsageEntry } from '../../../src/ai/logging/UsageLogger.ts';
import { parseSettings } from '../../../src/ai/settings/AISettings.ts';
import { FakeRequestLogStore, captureErrors } from '../../helpers/fakes.ts';

const settings = parseSettings({ 'ai.price.m1': '{"in_per_1m": 0.30, "out_per_1m": 2.50}' });
const entry: UsageEntry = {
	requestId: 'r1', userId: 'u1', role: 'student', facultyId: 'F1', topic: 'unclassified', outcome: 'answered',
	model: 'm1', promptVersion: 'v1', inputTokens: 1000, outputTokens: 200, classifierTokens: 0, embeddingTokens: 0,
	units: 1200, latencyMs: 50, toolRounds: 0, sourceCount: 0
};

test('estimates cost from the model price, 0 without a price', () => {
	assert.equal(estimateCostUsd(settings, 'm1', 1000, 200), 0.0008);   // 0.0003 + 0.0005
	assert.equal(estimateCostUsd(settings, 'other', 1000, 200), 0);
	assert.equal(estimateCostUsd(undefined, 'm1', 1000, 200), 0);
});

test('writes one row with the estimated cost', async () => {
	const store = new FakeRequestLogStore();
	await new UsageLogger(store).log(entry, settings);
	assert.equal(store.rows.length, 1);
	assert.equal(store.rows[0].costUsd, 0.0008);
	assert.equal(store.rows[0].requestId, 'r1');
});

test('a store failure never throws, is logged without details, and is remembered', async () => {
	const store = new FakeRequestLogStore();
	store.fail = true;
	const logger = new UsageLogger(store);
	const { logs } = await captureErrors(() => logger.log(entry, settings));
	assert.equal(logs.length, 1);
	assert.ok(logs[0].includes('request=r1') && logs[0].includes('kind=usage_log_failed'));
	assert.ok(logger.lastFailureAt instanceof Date);
});

test('tool arguments are stored without free text (FR-031, T053): ids, keys, dates, numbers and booleans stay', async () => {
	assert.deepEqual(argumentsForLog({ query: 'hiến máu', event: 'blood donation day', open_only: true, limit: 5,
		activity_ids: ['ACT-1', 'SEED-ACT-2'], section: '2.3', from: '2026-12-22', status: 'confirmed', category: 'Community Service',
		note: 'how do I get points', nested: { query: 'x' } }), {
		query: '[text: 8 chars]', event: '[text: 18 chars]', open_only: true, limit: 5, activity_ids: ['ACT-1', 'SEED-ACT-2'], section: '2.3',
		from: '2026-12-22', status: 'confirmed', category: '[text: 17 chars]', note: '[text: 19 chars]', nested: { query: '[text: 1 chars]' } });
	assert.equal(argumentsForLog({ query: 'quokka' }).query, '[text: 6 chars]', 'a one-word search is still text');
	const store = new FakeRequestLogStore();
	await new UsageLogger(store).log({ requestId: 'r1', userId: 'u', role: 'student', facultyId: null, topic: 't', outcome: 'answered',
		promptVersion: 'v', inputTokens: 1, outputTokens: 1, classifierTokens: 0, embeddingTokens: 0, units: 2, latencyMs: 1,
		toolRounds: 1, sourceCount: 0 } as UsageEntry, settings,
		[{ toolName: 'search_activities', arguments: { query: 'my secret question', open_only: false }, allowed: true, rowCount: 0, durationMs: 1 }]);
	assert.deepEqual(store.toolCalls[0]!.arguments, { query: '[text: 18 chars]', open_only: false });
});
