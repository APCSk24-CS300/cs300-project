// T034: the chat's limits over HTTP (specs/003 FR-011, FR-015 to FR-020, design 7.5, contracts/ai-chat-api.md steps 2, 8, 9, 10).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'ai-limits-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ProjectLimiter } = await import('../../src/ai/limits/ProjectLimiter.ts');
const { RepeatCache } = await import('../../src/ai/limits/RepeatCache.ts');
const { FakeFlagHistory, FakeIdentityStore, FakeRequestLogStore, FakeSettingsSource, FakeUsageWindowStore, FakeUserQuotaStore } =
	await import('../helpers/fakes.ts');

const quotas = new FakeUserQuotaStore(), usage = new FakeUsageWindowStore(), flagHistory = new FakeFlagHistory();
const log = new FakeRequestLogStore();
const settings = new FakeSettingsSource({ 'ai.limit.5h.student': '2000', 'ai.limit.week.student': '10000', 'ai.limit.min_units': '500',
	'ai.limit.project_rpm': '100', 'ai.limit.project_rpd': '1000' });
let modelCalls = 0;
let release: (() => void) | null = null;
let slow = false;

let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'ai-limits-test-secret')}`, 'Content-Type': 'application/json' });

async function chat(sub: string, message = 'How do I earn training points?') {
	const res = await fetch(`${base}/ai/chat`, { method: 'POST', headers: auth(sub), body: JSON.stringify({ message }) });
	return { status: res.status, body: await res.json() as any, retryAfter: res.headers.get('retry-after') };
}

before(async () => {
	console.error = () => {};
	server = createApp({
		llmClient: { async generate() {
			modelCalls++;
			if (slow) await new Promise<void>(res => { release = res; });
			return { text: 'Join volunteer activities.', blocked: false, usage: { inputTokens: 300, outputTokens: 300 }, model: 'm' };
		} },
		identityStore: new FakeIdentityStore(),
		settingsSource: settings,
		requestLogStore: log,
		aiLimits: { quotas, usage, flagHistory },
		aiAbuseLimits: { inFlight: true, ipLimitPerMinute: 1000, project: new ProjectLimiter(), repeatCache: new RepeatCache() },
		quiet: true
	}).listen(0);
	await new Promise(r => server.once('listening', r));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

beforeEach(() => {
	quotas.rows = {}; usage.rows = {}; usage.charges = []; log.rows = [];
	modelCalls = 0; slow = false; release = null;
});

test('the 5-hour bar fills, then 429 quota with the bar, limit, used, resets_at and Retry-After; no model call', async () => {
	assert.equal((await chat('student-1', 'q1')).status, 200);
	assert.equal((await chat('student-1', 'q2')).status, 200);
	assert.equal((await chat('student-1', 'q3')).status, 200);
	assert.equal((await chat('student-1', 'q4')).status, 200, '3 x 600 = 1800 used, still below 2000');
	const full = await chat('student-1', 'q5');
	assert.equal(full.status, 429);
	assert.equal(full.body.payload.data.reason, 'quota');
	assert.equal(full.body.payload.data.bar, '5h');
	assert.equal(full.body.payload.data.limit, 2000);
	assert.ok(full.body.payload.data.used >= 2000);
	assert.ok(full.body.payload.data.resets_at);
	assert.ok(Number(full.retryAfter) > 0);
	assert.equal(modelCalls, 4);
});

test('the weekly bar fills separately', async () => {
	const now = new Date();
	usage.rows['student-2'] = [{ windowType: 'week', windowStart: new Date(now.getTime() - 3_600_000), windowEnd: new Date(now.getTime() + 86_400_000),
		unitsUsed: 10000, requests: 20 }];
	const full = await chat('student-2');
	assert.equal(full.status, 429);
	assert.equal(full.body.payload.data.bar, 'week');
	assert.equal(modelCalls, 0);
});

test('parallel questions of one user on an almost full bar: only the first is answered, the others get 429 in_flight', async () => {
	slow = true;
	const first = chat('student-3', 'first');
	await new Promise(res => setTimeout(res, 50));
	const others = await Promise.all([chat('student-3', 'second'), chat('student-3', 'third')]);
	for (const o of others) {
		assert.equal(o.status, 429);
		assert.equal(o.body.payload.data.reason, 'in_flight');
		assert.equal(o.retryAfter, '2');
	}
	release!();
	assert.equal((await first).status, 200);
	assert.equal(modelCalls, 1);
	slow = false;
	assert.equal((await chat('student-3', 'after')).status, 200, 'free again once answered');
});

test('the same question within 2 minutes is answered from the cache: no model call, no units, still logged', async () => {
	const a = await chat('student-4', 'What does section 4.1 cover?');
	const b = await chat('student-4', 'What does section 4.1 cover?');
	assert.equal(a.status, 200);
	assert.equal(b.status, 200);
	assert.equal(b.body.payload.data.reply, a.body.payload.data.reply);
	assert.notEqual(b.body.payload.data.request_id, a.body.payload.data.request_id);
	assert.equal(modelCalls, 1);
	assert.equal(usage.charges.length, 1, 'the repeat is not charged');
	assert.equal(log.rows.at(-1)!.blockReason, 'repeat_cache');
	assert.equal(log.rows.at(-1)!.units, 0);
	const other = await chat('student-5', 'What does section 4.1 cover?');
	assert.equal(other.status, 200);
	assert.equal(modelCalls, 2, 'never replayed to another user');
});

test('project limits: over the minute budget the answer is a local 503 busy with Retry-After, logged as busy', async () => {
	const busyLog = new FakeRequestLogStore();
	const busyServer = createApp({
		llmClient: { async generate() { return { text: 'Answer.', blocked: false, usage: { inputTokens: 10, outputTokens: 10 }, model: 'm' }; } },
		identityStore: new FakeIdentityStore(),
		settingsSource: new FakeSettingsSource({ 'ai.limit.project_rpm': '1', 'ai.limit.project_rpd': '100' }),
		requestLogStore: busyLog,
		aiAbuseLimits: { project: new ProjectLimiter() },
		quiet: true
	}).listen(0);
	await new Promise(r => busyServer.once('listening', r));
	try {
		const url = `http://127.0.0.1:${(busyServer.address() as AddressInfo).port}/api/v1/ai/chat`;
		const send = (message: string) => fetch(url, { method: 'POST', headers: auth('student-6'), body: JSON.stringify({ message }) });
		assert.equal((await send('one')).status, 200);
		const busy = await send('two');
		assert.equal(busy.status, 503);
		assert.ok(Number(busy.headers.get('retry-after')) > 0);
		assert.equal(busyLog.rows.at(-1)!.outcome, 'busy');
		assert.equal(busyLog.rows.at(-1)!.blockReason, 'project_rpm');
	} finally {
		busyServer.close();
	}
});
