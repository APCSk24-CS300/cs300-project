import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { LLMClient } from '../../src/clients/LLMClient.ts';

/**
 * NFR-SCA-PHY-06 load check: N students send one chat question at the same time and every answer must
 * arrive within 30 s. The model is a fake with a fixed delay, so this measures the API Server and the AI
 * Gateway, not Google's quota. Skipped unless AI_BENCH=1.
 *   AI_BENCH=1 AI_BENCH_CONCURRENCY=50 AI_BENCH_LATENCY_MS=2000 node --import tsx --test tests/performance/ai-chat-performance.test.ts
 */
const enabled = process.env.AI_BENCH === '1';
const concurrency = Number(process.env.AI_BENCH_CONCURRENCY ?? 50);
const latencyMs = Number(process.env.AI_BENCH_LATENCY_MS ?? 2000);
const LIMIT_MS = 30_000;

process.env.JWT_SECRET = 'ai-bench-secret';
process.env.AI_HISTORY_SECRET = 'ai-bench-history-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore } = await import('../helpers/fakes.ts');

const fake: LLMClient = {
	generate: () => new Promise(r => setTimeout(() => r({ text: 'You earn training points by joining verified activities.', blocked: false }), latencyMs))
};

let server: Server, base: string;
before(async () => {
	if (!enabled) return;
	server = createApp({ llmClient: fake, identityStore: new FakeIdentityStore(), settingsSource: new FakeSettingsSource(),
		requestLogStore: new FakeRequestLogStore(), quiet: true }).listen(0);
	await new Promise(r => server.once('listening', r));
	base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
after(() => server?.close());

function percentile(sorted: number[], p: number) {
	return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

test(`NFR-SCA-PHY-06: ${concurrency} concurrent chat requests answer within 30 s`, { skip: !enabled }, async () => {
	// One student per request: the per-user limit is 10 per minute.
	const ask = async (i: number) => {
		const token = jwt.sign({ sub: `bench-student-${i}` }, 'ai-bench-secret');
		const started = performance.now();
		const res = await fetch(`${base}/api/v1/ai/chat`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ message: 'How do I earn training points?' })
		});
		await res.text();
		return { status: res.status, ms: performance.now() - started };
	};
	const wall = performance.now();
	const results = await Promise.all(Array.from({ length: concurrency }, (_, i) => ask(i)));
	const wallMs = performance.now() - wall;
	const times = results.map(r => r.ms).sort((a, b) => a - b);
	const statuses = results.reduce<Record<number, number>>((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});
	console.log(JSON.stringify({ concurrency, fakeModelLatencyMs: latencyMs, statuses,
		p50Ms: Math.round(percentile(times, 50)), p95Ms: Math.round(percentile(times, 95)),
		maxMs: Math.round(times[times.length - 1]), wallMs: Math.round(wallMs),
		overheadP95Ms: Math.round(percentile(times, 95) - latencyMs) }));
	assert.equal(statuses[200], concurrency, `all requests answered: ${JSON.stringify(statuses)}`);
	assert.ok(times[times.length - 1] < LIMIT_MS, 'slowest answer under 30 s');
});
