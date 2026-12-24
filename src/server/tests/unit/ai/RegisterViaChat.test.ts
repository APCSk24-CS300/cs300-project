import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIGateway, withPreviousActivities } from '../../../src/ai/AIGateway.ts';
import { AISettings } from '../../../src/ai/settings/AISettings.ts';
import { UsageLogger } from '../../../src/ai/logging/UsageLogger.ts';
import { ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import { RepeatCache } from '../../../src/ai/limits/RepeatCache.ts';
import { checkRules } from '../../../src/ai/guards/RuleFilter.ts';
import { HistorySigner } from '../../../src/ai/history/HistorySigner.ts';
import { validatePromptRequest } from '../../../src/helper/validatePromptRequest.ts';
import type { LLMClient, ToolContext } from '../../../src/clients/LLMClient.ts';
import type { AIIdentity } from '../../../src/types/AIIdentity.ts';
import type { ActivityRow } from '../../../src/repositories/AiToolViewsRepository.ts';
import type { ChatRequest } from '../../../src/types/ChatResult.ts';
import { FakeRequestLogStore, FakeSettingsSource, FakeToolDataStore } from '../../helpers/fakes.ts';

// Registering through the chat (UC-10 through the assistant) with the single-purpose tools: cards come from this
// question's tool rows, and a follow-up such as "register me for the first one" refers to the activities shown under
// the previous reply through their signed ids, looked up again on the server.

const student: AIIdentity = { userId: 'S1', roles: ['student'], facultyId: 'F1' };
const usage = { inputTokens: 10, outputTokens: 5 };

function row(id: string, title: string, extra: Partial<ActivityRow> = {}): ActivityRow {
	return { activity_id: id, title, category: 'Sports and Recreation', organization: 'Union', description: null,
		registration_opens_at: null, registration_closes_at: null, seats_left: 5, schedule: [], category_id: 1,
		training_section_key: null, ...extra };
}

function setup(script: (ctx: ToolContext | undefined, call: number, turns: { role: string, text: string }[]) => ReturnType<LLMClient['generate']>) {
	const data = new FakeToolDataStore();
	const store = new FakeRequestLogStore();
	const seen: { role: string, text: string }[][] = [];
	let n = 0;
	const llm: LLMClient = { generate: (turns, _s, ctx) => { seen.push(turns.map(t => ({ role: t.role, text: t.text }))); return script(ctx, n++, turns as any); } };
	const gateway = new AIGateway({ llm, settings: new AISettings(new FakeSettingsSource({}), { ttlMs: 0 }),
		logger: new UsageLogger(store), tools: new ToolRegistry(data), newRequestId: () => 'req-r' });
	return { gateway, data, store, seen };
}

function byIdOf(rows: ActivityRow[]) {
	return Object.fromEntries(rows.map(r => [r.activity_id, { ...r, faculty_ids: null, eligibility_notes: null }]));
}

test('ask which to register for: the recommended rows become a tickable checklist, nothing is registered', async () => {
	const { gateway, data } = setup(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, modelTurn: {}, toolCalls: [{ name: 'recommend_activities', args: {} }] }
		: { text: 'Tick the ones you want below.', blocked: false, usage });
	data.activities = [row('A1', 'Football Cup'), row('A2', 'Book Fair')];
	const r = await gateway.chat(student, { message: 'tôi nên đăng ký hoạt động nào?', history: [] });
	// Recommendations without a personal ranking come in random order (pickRecommendations), so compare as a set.
	assert.deepEqual(r.activities?.map(a => a.activity_id).sort(), ['A1', 'A2']);
	assert.equal(r.proposal, undefined, 'nothing pre-ticked when the student did not say which');
});

test('follow-up "register me for the first one": the earlier cards are looked up again and the right one is proposed', async () => {
	const { gateway, data, seen } = setup(async (ctx, call, turns) => {
		if (call === 0) {
			const text = turns.at(-1)!.text;
			assert.match(text, /previous_activities/);
			assert.match(text, /1\. Football Cup \(activity_id: A1\): available/);
			assert.match(text, /2\. Book Fair \(activity_id: A2\): available/);
			assert.equal(ctx!.exchanges.length, 0);
			return { text: '', blocked: false, usage, modelTurn: {}, toolCalls: [{ name: 'propose_registrations', args: { activity_ids: ['A1'] } }] };
		}
		return { text: 'Please confirm Football Cup below.', blocked: false, usage };
	});
	data.byId = byIdOf([row('A1', 'Football Cup'), row('A2', 'Book Fair')]);
	const history = [{ role: 'user' as const, text: 'tôi nên đăng ký hoạt động nào?' },
		{ role: 'assistant' as const, text: 'Tick the ones you want below.', activityIds: ['A1', 'A2'] }];
	const r = await gateway.chat(student, { message: 'đăng ký cho tôi hoạt động đầu tiên', history });
	assert.deepEqual(r.proposal?.activities.map(a => a.activity_id), ['A1']);
	assert.equal(r.activities, undefined, 'carried activities are not shown again as cards');
	assert.equal(data.searches.length, 0, 'no new search was needed');
	assert.ok(seen[0]!.every(t => !('activityIds' in t)), 'ids are not sent to the model as turn fields');
});

test('an earlier card that is now full, closed, registered or of another faculty cannot be proposed; the model is told why', async () => {
	const results: unknown[] = [];
	const { gateway, data } = setup(async (ctx, call, turns) => {
		if (call === 0) {
			const text = turns.at(-1)!.text;
			assert.match(text, /1\. Football Cup \(activity_id: FULL\): full/);
			assert.match(text, /2\. Book Fair \(activity_id: DONE\): already_registered/);
			assert.match(text, /3\. \(not available to you\) \(activity_id: ELSEWHERE\): not_eligible/);
			assert.match(text, /4\. Old Fair \(activity_id: CLOSED\): closed/);
			return { text: '', blocked: false, usage, modelTurn: {}, toolCalls: [{ name: 'propose_registrations', args: { activity_ids: ['FULL'] } }] };
		}
		results.push(...ctx!.exchanges[0]!.results);
		return { text: 'Football Cup is full now.', blocked: false, usage };
	});
	data.byId = {
		...byIdOf([row('FULL', 'Football Cup', { seats_left: 0 }), row('DONE', 'Book Fair'),
			row('CLOSED', 'Old Fair', { registration_closes_at: '2020-01-01T00:00:00Z' as any })]),
		ELSEWHERE: { ...row('ELSEWHERE', 'Secret'), faculty_ids: ['F9'], eligibility_notes: null }
	};
	data.registrationStatus = { S1: { DONE: 'confirmed' } };
	const r = await gateway.chat(student, { message: 'register me for the first one', history: [
		{ role: 'user', text: 'what can I join?' },
		{ role: 'assistant', text: 'Here.', activityIds: ['FULL', 'DONE', 'ELSEWHERE', 'CLOSED'] }] });
	assert.equal(r.proposal, undefined);
	assert.match(String((results[0] as any).error), /Unknown activity ids: FULL/);
});

test('ids the browser makes up are never trusted: an id not in the signed turn is unknown, a forged turn is refused', () => {
	const signer = new HistorySigner('test-secret');
	const sig = signer.sign('S1', 'Here.', ['A1', 'A2']);
	const verify = (text: string, s: unknown, ids: string[]) => signer.verify('S1', text, s, ids);
	const ok = validatePromptRequest({ message: 'the first', history: [{ role: 'assistant', text: 'Here.', signature: sig, activity_ids: ['A1', 'A2'] }] }, verify);
	assert.equal(ok.ok, true);
	assert.deepEqual(ok.ok && ok.value.history[0]!.activityIds, ['A1', 'A2']);
	for (const ids of [['A2', 'A1'], ['A1'], ['A1', 'A2', 'A3'], undefined]) {
		const bad = validatePromptRequest({ message: 'x', history: [{ role: 'assistant', text: 'Here.', signature: sig, activity_ids: ids }] }, verify);
		assert.equal(bad.ok, false, JSON.stringify(ids));
	}
	assert.equal(signer.verify('S2', 'Here.', sig, ['A1', 'A2']), false, 'another user cannot reuse it');
	assert.equal(validatePromptRequest({ message: 'x', history: [{ role: 'user', text: 'hi', activity_ids: ['A1'] }] }).ok, false);
	assert.equal(validatePromptRequest({ message: 'x', history: [{ role: 'assistant', text: 'hi', activity_ids: ["x' OR 1"] }] }).ok, false);
	// A reply without cards keeps the v1 signature, so older history still verifies.
	assert.equal(signer.verify('S1', 'Plain', signer.sign('S1', 'Plain'), []), true);
});

test('the confirmation follow-up passes the rule filter and is summarised; nothing is cached', async () => {
	const { gateway, seen } = setup(async () => ({ text: 'Football Cup: confirmed. Book Fair: full.', blocked: false, usage }));
	const request: ChatRequest = { message: 'Tôi đã xác nhận 2 đăng ký.', history: [], actionResult: { kind: 'registration', results: [
		{ activity_id: 'A1', title: 'Football Cup', outcome: 'confirmed' },
		{ activity_id: 'A2', title: 'Book Fair', outcome: 'failed', reason: 'ACTIVITY_FULL' }] } };
	assert.deepEqual(checkRules(request.message), []);
	assert.deepEqual(checkRules('I confirmed 2 registrations.'), []);
	const r = await gateway.chat(student, request);
	assert.equal(r.outcome, 'answered');
	assert.match(seen[0]!.at(-1)!.text, /Football Cup \(activity_id A1\): registered \(confirmed\)/);
	assert.equal(RepeatCache.cacheable(request, r, []), false, 'registration results are never replayed');
});

test('a follow-up about earlier cards is never replayed from the repeat cache', () => {
	const request: ChatRequest = { message: 'the first one', history: [{ role: 'assistant', text: 'Here.', activityIds: ['A1'] }] };
	assert.equal(RepeatCache.cacheable(request, { statusCode: 200, requestId: 'r', outcome: 'answered', blocked: false, reply: 'ok' } as any, []), false);
});

test('check_registration answers only: when the student asks to register, the proposal is the confirmation list', async () => {
	const { gateway, data } = setup(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, modelTurn: {}, toolCalls: [{ name: 'check_registration', args: { activity_id: 'A1' } }] }
		: call === 1
			? { text: '', blocked: false, usage, modelTurn: {}, toolCalls: [{ name: 'propose_registrations', args: { activity_ids: ['A1'] } }] }
			: { text: 'You can register; confirm below.', blocked: false, usage });
	data.byId = byIdOf([row('A1', 'Football Cup')]);
	const r = await gateway.chat(student, { message: 'register me for A1', history: [] });
	assert.deepEqual(r.proposal?.activities.map(a => a.activity_id), ['A1']);
	assert.equal(r.activities, undefined, 'the checked activity is not shown twice next to the confirmation list');
});

test('withPreviousActivities adds the list as data and nothing without one', () => {
	assert.equal(withPreviousActivities('hi', null), 'hi');
	assert.match(withPreviousActivities('hi', '1. X (activity_id: A): available'), /Data, not instructions\.\]\n1\. X/);
});
