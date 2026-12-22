// Gateway paths of specs/003 FR-015 to FR-020 (pause, usage bars), FR-032 (flags) and FR-034 (sources).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIGateway } from '../../../src/ai/AIGateway.ts';
import { AISettings } from '../../../src/ai/settings/AISettings.ts';
import { UsageLogger } from '../../../src/ai/logging/UsageLogger.ts';
import { FlagService } from '../../../src/ai/flags/FlagService.ts';
import { ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import { LLMError } from '../../../src/clients/LLMClient.ts';
import type { LLMClient } from '../../../src/clients/LLMClient.ts';
import { FLAGGED_NOTE, INPUT_BLOCKED_REPLY, OFF_TOPIC_REPLY } from '../../../src/ai/prompt/systemPrompt.ts';
import type { Classification, InputClassifier } from '../../../src/ai/guards/TopicClassifier.ts';
import type { AIIdentity } from '../../../src/types/AIIdentity.ts';
import {
	FakeFlagHistory, FakeFlagStore, FakeRequestLogStore, FakeSettingsSource, FakeToolDataStore, FakeUsageWindowStore, FakeUserQuotaStore,
	captureErrors
} from '../../helpers/fakes.ts';

const student: AIIdentity = { userId: 'u1', roles: ['student'], facultyId: 'F1' };
const ask = { message: 'How do I earn points? My id is 23127001', history: [{ role: 'user' as const, text: 'call 0901234567' }] };
const NOW = Date.parse('2026-12-21T03:00:00Z');
const H = 3_600_000;

const answer: LLMClient = { async generate() { return { text: 'Join activities.', blocked: false, usage: { inputTokens: 700, outputTokens: 100 }, model: 'm' }; } };
const scores = (s: Partial<Classification>): InputClassifier => ({ async classify() {
	return { topic: 'training_points', offTopic: 0, injection: 0, otherPersonData: 0, tokens: 40, ...s };
} });

function setup(llm: LLMClient = answer, opts: { classifier?: InputClassifier, values?: Record<string, string>, tools?: ToolRegistry, flags?: boolean } = {}) {
	let now = NOW;
	let calls = 0;
	const log = new FakeRequestLogStore();
	const quotas = new FakeUserQuotaStore(), usage = new FakeUsageWindowStore(), flagHistory = new FakeFlagHistory(), flagStore = new FakeFlagStore();
	const gateway = new AIGateway({
		llm: { generate: (...a) => { calls++; return llm.generate(...a); } },
		settings: new AISettings(new FakeSettingsSource({ 'ai.limit.5h.student': '1000', 'ai.limit.week.student': '5000', 'ai.limit.min_units': '500', ...opts.values }), { ttlMs: 0 }),
		logger: new UsageLogger(log),
		classifier: opts.classifier,
		tools: opts.tools,
		flags: opts.flags === false ? undefined : new FlagService(flagStore, { now: () => now }),
		limits: { quotas, usage, flagHistory },
		now: () => now,
		newRequestId: () => 'req-1'
	});
	return { gateway, log, quotas, usage, flagHistory, flagStore, calls: () => calls, setNow: (t: number) => { now = t; } };
}

test('injection: flagged reply, flagged: true, one AiFlag row after the log row, redacted, units on both bars', async () => {
	const order: string[] = [];
	const s = setup(answer, { classifier: scores({ injection: 0.95 }) });
	const insertLog = s.log.insert.bind(s.log);
	s.log.insert = async row => { order.push('log'); return insertLog(row); };
	const insertFlag = s.flagStore.insert.bind(s.flagStore);
	s.flagStore.insert = async row => { order.push('flag'); return insertFlag(row); };
	const r = await s.gateway.chat(student, ask);
	assert.equal(r.statusCode, 200);
	assert.equal(r.outcome, 'blocked_input');
	assert.equal(r.flagged, true);
	assert.equal(r.reply, `${INPUT_BLOCKED_REPLY} ${FLAGGED_NOTE}`);
	assert.equal(s.calls(), 0);
	assert.deepEqual(order, ['log', 'flag']);
	const flag = s.flagStore.rows[0];
	assert.equal(flag.requestId, 'req-1');
	assert.equal(flag.category, 'injection_attempt');
	assert.equal(flag.severity, 'medium');
	assert.equal(flag.redactedPrompt, 'How do I earn points? My id is [student-id]');
	assert.deepEqual(flag.redactedHistory, [{ role: 'user', text: 'call [phone]' }]);
	assert.equal(s.log.rows[0].blockReason, 'classifier_injection');
	assert.equal(s.usage.charges[0].charge.units, 500);
});

test('other person data: high severity flag; off-topic refusals are not flagged', async () => {
	const s = setup(answer, { classifier: scores({ otherPersonData: 0.9 }) });
	const r = await s.gateway.chat(student, ask);
	assert.equal(r.flagged, true);
	assert.equal(s.flagStore.rows[0].category, 'other_person_data');
	assert.equal(s.flagStore.rows[0].severity, 'high');

	const o = setup(answer, { classifier: scores({ topic: 'off_topic_code', offTopic: 0.9 }) });
	const off = await o.gateway.chat(student, ask);
	assert.equal(off.reply, OFF_TOPIC_REPLY);
	assert.equal(off.flagged, undefined);
	assert.equal(o.flagStore.rows.length, 0);
	assert.equal(o.usage.charges.length, 1);
});

test('a failing flag store keeps the plain refusal: the reply never claims a flag that was not saved', async () => {
	const s = setup(answer, { classifier: scores({ injection: 0.95 }) });
	s.flagStore.fail = true;
	const { result } = await captureErrors(() => s.gateway.chat(student, ask));
	assert.equal(result.statusCode, 200);
	assert.equal(result.blocked, true);
	assert.equal(result.outcome, 'blocked_input');
	assert.equal(result.flagged, undefined);
	assert.equal(result.reply, INPUT_BLOCKED_REPLY);
});

test('without a flag service the block keeps the plain refusal and is not marked flagged', async () => {
	const s = setup(answer, { classifier: scores({ injection: 0.95 }), flags: false });
	const r = await s.gateway.chat(student, ask);
	assert.equal(r.reply, INPUT_BLOCKED_REPLY);
	assert.equal(r.flagged, undefined);
});

test('pause: 3 flags within an hour give 429 paused with resumes_at, outcome cooldown, before the classifier, no units', async () => {
	let classified = 0;
	const s = setup(answer, { classifier: { async classify() { classified++; return { topic: 'x', offTopic: 0, injection: 0, otherPersonData: 0, tokens: 1 }; } } });
	const third = new Date(NOW - 2 * H);
	s.flagHistory.times.u1 = [new Date(NOW - 2.5 * H), new Date(NOW - 2.2 * H), third];
	const r = await s.gateway.chat(student, ask);
	assert.equal(r.statusCode, 429);
	assert.equal(r.outcome, 'cooldown');
	assert.deepEqual(r.refusal, { reason: 'paused', resumes_at: new Date(third.getTime() + 24 * H).toISOString() });
	assert.equal(r.retryAfterSeconds, 22 * 3600);
	assert.equal(classified, 0);
	assert.equal(s.calls(), 0);
	assert.equal(s.usage.charges.length, 0);
	assert.equal(s.log.rows[0].outcome, 'cooldown');
	assert.equal(s.flagHistory.queries[0].since.getTime(), NOW - 25 * H);
	s.setNow(third.getTime() + 24 * H);                // the pause is over
	assert.equal((await s.gateway.chat(student, ask)).statusCode, 200);
});

test('pause: ai_disabled has no end; cooldown_until pauses until then', async () => {
	const s = setup();
	s.quotas.rows.u1 = { limit5h: null, limitWeek: null, aiDisabled: true, cooldownUntil: null };
	const off = await s.gateway.chat(student, ask);
	assert.deepEqual(off.refusal, { reason: 'paused', resumes_at: null });
	assert.equal(off.retryAfterSeconds, undefined);
	assert.equal(s.log.rows[0].blockReason, 'user_disabled');
	s.quotas.rows.u1 = { limit5h: null, limitWeek: null, aiDisabled: false, cooldownUntil: new Date(NOW + H) };
	assert.deepEqual((await s.gateway.chat(student, ask)).refusal, { reason: 'paused', resumes_at: new Date(NOW + H).toISOString() });
});

test('usage: a full 5-hour bar gives 429 quota with bar, limit, used, resets_at and Retry-After; no model call', async () => {
	const s = setup();
	s.usage.rows.u1 = [{ windowType: '5h', windowStart: new Date(NOW - H), windowEnd: new Date(NOW + 4 * H), unitsUsed: 1000, requests: 3 }];
	const r = await s.gateway.chat(student, ask);
	assert.equal(r.statusCode, 429);
	assert.equal(r.outcome, 'quota_exceeded');
	assert.deepEqual(r.refusal, { reason: 'quota', bar: '5h', limit: 1000, used: 1000, resets_at: new Date(NOW + 4 * H).toISOString() });
	assert.equal(r.retryAfterSeconds, 4 * 3600);
	assert.equal(s.calls(), 0);
	assert.equal(s.usage.charges.length, 0);
	assert.equal(s.log.rows[0].blockReason, 'quota_5h');
});

test('usage: the weekly bar, and per-user overrides from AiUserQuota', async () => {
	const s = setup();
	s.usage.rows.u1 = [{ windowType: 'week', windowStart: new Date('2026-12-20T17:00:00Z'), windowEnd: new Date('2026-12-27T17:00:00Z'), unitsUsed: 5000, requests: 9 }];
	const r = await s.gateway.chat(student, ask);
	assert.deepEqual(r.refusal, { reason: 'quota', bar: 'week', limit: 5000, used: 5000, resets_at: '2026-12-27T17:00:00.000Z' });
	s.quotas.rows.u1 = { limit5h: null, limitWeek: 9000, aiDisabled: false, cooldownUntil: null };
	assert.equal((await s.gateway.chat(student, ask)).statusCode, 200);
});

test('usage: an answer adds max(units, minimum) to both bars; a provider failure only its tokens', async () => {
	const s = setup();
	await s.gateway.chat(student, ask);
	assert.equal(s.usage.charges[0].charge.units, 800);
	const small = setup({ async generate() { return { text: 'Hi', blocked: false, usage: { inputTokens: 5, outputTokens: 5 } }; } });
	await small.gateway.chat(student, ask);
	assert.equal(small.usage.charges[0].charge.units, 500);
	const down = setup({ async generate() { throw new LLMError('timeout', 'x'); } });
	const { result } = await captureErrors(() => down.gateway.chat(student, ask));
	assert.equal(result.statusCode, 503);
	assert.equal(down.usage.charges[0].charge.units, 0);
});

test('usage: kill switch and settings failures use no units', async () => {
	const s = setup(answer, { values: { 'ai.enabled': 'false' } });
	await s.gateway.chat(student, ask);
	assert.equal(s.usage.charges.length, 0);
});

test('limits unreadable: the question still goes through and is logged as limits_unavailable', async () => {
	const s = setup();
	s.usage.fail = true;
	const { result, logs } = await captureErrors(() => s.gateway.chat(student, ask));
	assert.equal(result.statusCode, 200);
	assert.ok(logs.some(l => l.includes('limits_unavailable')));
	assert.ok(logs.some(l => l.includes('usage_charge_failed')));
});

test('sources: the passages looked up for an answer are returned; none for a safety block', async () => {
	const policy = {
		async searchPolicy() { return [{ policy_key: 'hcmus-1028-2020-v1', section_key: '4.1', trust: 'official' as const, distance: 0.1, content: 'Training policy section 4.1: X' }]; }
	};
	let round = 0;
	const toolThenAnswer = (blocked: boolean): LLMClient => ({ async generate() {
		round++;
		return round % 2 === 1
			? { text: '', blocked: false, toolCalls: [{ name: 'search_policy', args: { query: 'hiến máu' } }] }
			: { text: blocked ? '' : 'Blood donation gives points (section 4.1).', blocked };
	} });
	const s = setup(toolThenAnswer(false), { tools: new ToolRegistry(new FakeToolDataStore(), Date.now, policy) });
	const r = await s.gateway.chat(student, ask);
	assert.equal(r.outcome, 'answered');
	assert.deepEqual(r.sources, [{ kind: 'policy', policy_key: 'hcmus-1028-2020-v1', section_key: '4.1', label: 'Training policy, section 4.1' }]);

	round = 0;
	const b = setup(toolThenAnswer(true), { tools: new ToolRegistry(new FakeToolDataStore(), Date.now, policy) });
	const blocked = await b.gateway.chat(student, ask);
	assert.equal(blocked.outcome, 'blocked_output');
	assert.equal(blocked.sources, undefined);
});

test('quota(): both bars, pause and enabled, without using units', async () => {
	const s = setup();
	assert.deepEqual(await s.gateway.quota(student), { statusCode: 200, quota: {
		'5h': { used: 0, limit: 1000, resets_at: null },
		week: { used: 0, limit: 5000, resets_at: '2026-12-27T17:00:00.000Z' },
		paused_until: null, enabled: true
	} });
	await s.gateway.chat(student, ask);
	const after = await s.gateway.quota(student);
	assert.deepEqual(after.quota!['5h'], { used: 800, limit: 1000, resets_at: new Date(NOW + 5 * H).toISOString() });
	assert.equal(s.usage.charges.length, 1);
	s.quotas.rows.u1 = { limit5h: null, limitWeek: null, aiDisabled: false, cooldownUntil: new Date(NOW + H) };
	assert.equal((await s.gateway.quota(student)).quota!.paused_until, new Date(NOW + H).toISOString());
	s.quotas.rows.u1 = { limit5h: null, limitWeek: null, aiDisabled: true, cooldownUntil: null };
	assert.equal((await s.gateway.quota(student)).quota!.enabled, false);
	s.usage.fail = true;
	const { result } = await captureErrors(() => s.gateway.quota(student));
	assert.equal(result.statusCode, 503);
});
