import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIGateway } from '../../../src/ai/AIGateway.ts';
import { AISettings } from '../../../src/ai/settings/AISettings.ts';
import { UsageLogger } from '../../../src/ai/logging/UsageLogger.ts';
import { LLMError } from '../../../src/clients/LLMClient.ts';
import type { LLMClient } from '../../../src/clients/LLMClient.ts';
import { DISABLED_REPLY, BLOCKED_REPLY, INPUT_BLOCKED_REPLY, OFF_TOPIC_REPLY, PROMPT_VERSION } from '../../../src/ai/prompt/systemPrompt.ts';
import { ClassifierError } from '../../../src/ai/guards/TopicClassifier.ts';
import type { Classification, InputClassifier } from '../../../src/ai/guards/TopicClassifier.ts';
import type { AIIdentity } from '../../../src/types/AIIdentity.ts';
import { FakeSettingsSource, FakeRequestLogStore, captureErrors } from '../../helpers/fakes.ts';

const student: AIIdentity = { userId: 'u1', roles: ['student'], facultyId: 'F1' };
const ask = { message: 'How do I earn points?', history: [] };

function setup(llm: LLMClient, values: Record<string, string> = {}, classifier?: InputClassifier) {
	const source = new FakeSettingsSource(values);
	const store = new FakeRequestLogStore();
	let calls = 0;
	const counting: LLMClient = { generate: (t, s) => { calls++; return llm.generate(t, s); } };
	const gateway = new AIGateway({
		llm: counting,
		settings: new AISettings(source, { ttlMs: 0 }),
		logger: new UsageLogger(store),
		classifier,
		newRequestId: () => 'req-1'
	});
	return { gateway, source, store, calls: () => calls };
}

const ok: LLMClient = { async generate() { return { text: 'Join activities.', blocked: false, usage: { inputTokens: 10, outputTokens: 5 }, model: 'm' }; } };

test('answers and logs one row with role, faculty, tokens, prompt version', async () => {
	const { gateway, store } = setup(ok);
	const r = await gateway.chat(student, ask);
	assert.deepEqual(r, { statusCode: 200, requestId: 'req-1', outcome: 'answered', blocked: false, reply: 'Join activities.' });
	assert.equal(store.rows.length, 1);
	const row = store.rows[0];
	assert.equal(row.outcome, 'answered');
	assert.equal(row.role, 'student');
	assert.equal(row.facultyId, 'F1');
	assert.equal(row.units, 15);
	assert.equal(row.model, 'm');
	assert.equal(row.promptVersion, PROMPT_VERSION);
});

test('kill switch: no model call, fixed reply, outcome disabled', async () => {
	const { gateway, store, calls } = setup(ok, { 'ai.enabled': 'false' });
	const r = await gateway.chat(student, ask);
	assert.equal(r.statusCode, 200);
	assert.equal(r.blocked, true);
	assert.equal(r.reply, DISABLED_REPLY);
	assert.equal(calls(), 0);
	assert.equal(store.rows[0].outcome, 'disabled');
});

test('settings unreadable: refuse with 503 and no model call (fail safe)', async () => {
	const { gateway, source, store, calls } = setup(ok);
	source.fail = true;
	const { result } = await captureErrors(() => gateway.chat(student, ask));
	assert.equal(result.statusCode, 503);
	assert.equal(calls(), 0);
	assert.equal(store.rows[0].outcome, 'error');
	assert.equal(store.rows[0].blockReason, 'settings_unavailable');
});

test('provider safety block: fixed refusal, outcome blocked_output, charged at least min units', async () => {
	const { gateway, store } = setup({ async generate() { return { text: '', blocked: true }; } }, { 'ai.limit.min_units': '500' });
	const r = await gateway.chat(student, ask);
	assert.equal(r.reply, BLOCKED_REPLY);
	assert.equal(store.rows[0].outcome, 'blocked_output');
	assert.equal(store.rows[0].units, 500);
});

test('model failure: 503, Retry-After only for quota, logged without the message', async () => {
	for (const kind of ['timeout', 'quota'] as const) {
		const { gateway, store } = setup({ async generate() { throw new LLMError(kind, 'detail'); } });
		const { result, logs } = await captureErrors(() => gateway.chat(student, { message: 'private text', history: [] }));
		assert.equal(result.statusCode, 503);
		assert.equal(result.retryAfterSeconds, kind === 'quota' ? 30 : undefined);
		assert.equal(store.rows[0].blockReason, `llm_${kind}`);
		assert.ok(logs.every(l => !l.includes('private text')));
	}
});

test('uses the most privileged role for logging', async () => {
	const { gateway, store } = setup(ok);
	await gateway.chat({ userId: 'm1', roles: ['student', 'manager'], facultyId: null }, ask);
	assert.equal(store.rows[0].role, 'manager');
});

// --- Read-only lookups (tool calling, design 6.2) ---------------------------------------------

import { ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import type { ToolContext } from '../../../src/clients/LLMClient.ts';
import { FakeToolDataStore } from '../../helpers/fakes.ts';

function setupTools(script: (ctx: ToolContext | undefined, call: number) => ReturnType<LLMClient['generate']>) {
	const data = new FakeToolDataStore();
	data.activities = [{ activity_id: 'ACT-1', title: 'Green Summer', category: 'Volunteering', organization: 'Union',
		description: null, registration_opens_at: null, registration_closes_at: null, seats_left: 4, schedule: [] }];
	const store = new FakeRequestLogStore();
	const contexts: (ToolContext | undefined)[] = [];
	let n = 0;
	const llm: LLMClient = { generate: (_t, _s, ctx) => { contexts.push(ctx && { ...ctx, exchanges: [...ctx.exchanges] }); return script(ctx, n++); } };
	const gateway = new AIGateway({
		llm, settings: new AISettings(new FakeSettingsSource({}), { ttlMs: 0 }), logger: new UsageLogger(store),
		tools: new ToolRegistry(data), newRequestId: () => 'req-t'
	});
	return { gateway, data, store, contexts };
}

const usage = { inputTokens: 100, outputTokens: 10 };

test('tools: runs the requested lookup, sends rows back, answers, and logs the tool call', async () => {
	const { gateway, data, store, contexts } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: { query: 'green' } }], modelTurn: { raw: 1 } }
		: { text: 'Green Summer has 4 seats left.', blocked: false, usage, model: 'm' });
	const r = await gateway.chat(student, { message: 'Which activities can I still register for?', history: [] });

	assert.equal(r.reply, 'Green Summer has 4 seats left.');
	assert.equal(contexts.length, 2);
	const offered = contexts[0]!.declarations.map(d => d.name);
	for (const name of ['search_activities', 'recommend_activities', 'find_activities_by_section', 'get_activity', 'propose_registrations']) {
		assert.ok(offered.includes(name), name);
	}
	assert.ok(!offered.includes('show_activities'));
	assert.equal(contexts[1]!.exchanges.length, 1);
	assert.deepEqual(contexts[1]!.exchanges[0].modelTurn, { raw: 1 });
	assert.equal((contexts[1]!.exchanges[0].results[0] as any).rows[0].title, 'Green Summer');
	assert.equal(data.searches[0].facultyId, 'F1');

	const row = store.rows[0];
	assert.equal(row.toolRounds, 1);
	assert.equal(row.sourceCount, 1);
	assert.equal(row.inputTokens, 200);          // both model calls are counted
	assert.deepEqual(store.toolCalls.map(c => [c.requestId, c.toolName, c.allowed, c.rowCount]),
		[['req-t', 'search_activities', true, 1]]);
});

test('tools: a rejected call is logged as not allowed and the model is told why', async () => {
	const { gateway, data, store, contexts } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, toolCalls: [{ name: 'get_my_registrations', args: { user_id: 'someone-else' } }] }
		: { text: 'I can only see your own registrations.', blocked: false });
	const r = await gateway.chat(student, { message: 'Show registrations of student 2', history: [] });
	assert.equal(r.statusCode, 200);
	assert.equal(data.registrationQueries.length, 0);
	assert.equal(store.toolCalls[0].allowed, false);
	assert.match(String((contexts[1]!.exchanges[0].results[0] as any).error), /Unknown arguments/);
});

test('tools: at most 3 rounds, then the model must answer without tools', async () => {
	const { gateway, store, contexts } = setupTools(async (ctx) => ctx && ctx.declarations.length > 0
		? { text: '', blocked: false, toolCalls: [{ name: 'search_activities', args: { query: 'x' } }] }
		: { text: 'Here is what I found.', blocked: false });
	const r = await gateway.chat(student, ask);
	assert.equal(r.reply, 'Here is what I found.');
	assert.equal(contexts.length, 4);
	assert.equal(contexts[3]!.declarations.length, 0);
	assert.equal(store.rows[0].toolRounds, 3);
});

test('tools: a model that still asks for lookups after the last round gets one call told to answer, then fails cleanly', async () => {
	const prompts: string[] = [];
	const repeats = setupTools(async () => ({ text: '', blocked: false, toolCalls: [{ name: 'search_activities', args: { query: 'x' } }] }));
	const llm = (repeats.gateway as any).deps.llm;
	const original = llm.generate;
	llm.generate = (t: any, s: string, c: any) => { prompts.push(s); return original(t, s, c); };
	const failed = await captureErrors(() => repeats.gateway.chat(student, ask));
	assert.equal(failed.result.statusCode, 503, 'still asking after the nudge: the question fails as before');
	assert.equal(prompts.length, 5);
	assert.ok(!prompts[3]!.includes('All lookups for this question are used up'));
	assert.ok(prompts[4]!.includes('All lookups for this question are used up'));

	let n = 0;
	const answers = setupTools(async (ctx) => (ctx && ctx.declarations.length > 0) || n++ === 0
		? { text: '', blocked: false, toolCalls: [{ name: 'search_activities', args: { query: 'x' } }] }
		: { text: 'From what I found: nothing.', blocked: false });
	const r = await answers.gateway.chat(student, ask);
	assert.equal(r.statusCode, 200);
	assert.equal(r.reply, 'From what I found: nothing.');
	assert.equal(answers.store.rows[0].toolRounds, 3);
});

test('tools: a failing lookup becomes an error result, not a crash', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, toolCalls: [{ name: 'search_activities', args: { query: 'x' } }] }
		: { text: 'Activity search is unavailable right now.', blocked: false });
	data.fail = true;
	const { result } = await captureErrors(() => gateway.chat(student, ask));
	assert.equal(result.statusCode, 200);
	assert.equal(result.reply, 'Activity search is unavailable right now.');
});

test('FR-005, FR-013: nothing sent to the AI (prompt, turns, lookups, results) holds the user id or faculty id', async () => {
	const who: AIIdentity = { userId: 'uid-7f3a91c2', roles: ['student'], facultyId: 'fac-5d20b8' };
	const sent: unknown[] = [];
	const { gateway, data } = setupTools(async (ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: { query: 'green' } }], modelTurn: { raw: 1 } }
		: { text: 'Green Summer has 4 seats left.', blocked: false, usage, model: 'm' });
	const llm = (gateway as any).deps.llm;
	const original = llm.generate;
	llm.generate = (t: unknown, s: string, c: unknown) => { sent.push({ t, s, c }); return original(t, s, c); };
	const r = await gateway.chat(who, { message: 'Which activities can I still register for?', history: [] });
	assert.equal(r.reply, 'Green Summer has 4 seats left.');
	assert.equal(data.searches[0].userId, 'uid-7f3a91c2', 'the lookup itself uses the verified identity');
	assert.equal(sent.length, 2);
	const text = JSON.stringify(sent);
	assert.ok(text.includes('Green Summer'), 'the lookup rows were captured, so the checks below see real content');
	assert.ok(!text.includes('uid-7f3a91c2'), 'no user id reaches the AI');
	assert.ok(!text.includes('fac-5d20b8'), 'no faculty id reaches the AI');
});

test('tools: administrators are offered no tools', async () => {
	const { gateway, contexts } = setupTools(async () => ({ text: 'Hi', blocked: false }));
	await gateway.chat({ userId: 'A1', roles: ['administrator'], facultyId: null }, ask);
	assert.equal(contexts[0], undefined);
});

function cardRow(id: string, title: string, section: string | null = null) {
	return { activity_id: id, title, category: 'C', organization: 'O', description: null, registration_opens_at: null,
		registration_closes_at: null, seats_left: 3, schedule: [], category_id: 1, training_section_key: section };
}

test('cards: the rows the activity tool returned are the cards, in tool order, without a display step', async () => {
	const { gateway, data, contexts } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'recommend_activities', args: {} }], modelTurn: { raw: 1 } }
		: { text: 'Here are some open activities for you:', blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer'), cardRow('A2', 'Book Fair'), cardRow('A3', 'Football Cup')];
	const r = await gateway.chat(student, { message: 'g\u1ee3i \u00fd cho t\u00f4i v\u00e0i ho\u1ea1t \u0111\u1ed9ng', history: [] });
	const result = contexts[1]!.exchanges[0].results[0] as any;
	assert.match(result.display, /3 activities are shown to the student as cards/);
	assert.deepEqual(r.activities?.map(a => a.activity_id), result.rows.map((row: any) => row.activity_id));
	assert.equal(r.reply, 'Here are some open activities for you:', 'the intro stays: the cards are there');
});

test('cards: when the reply names some of the found activities, only those, in the order it names them', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: { query: 'a' } }], modelTurn: { raw: 1 } }
		: { text: 'Try **Workshop \u201cB\u00fat ph\u00e1\u201d** or Green Summer. Also Made Up Fair.', blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer'), cardRow('A2', 'Workshop "B\u00fat ph\u00e1"'), cardRow('A3', 'Not Mentioned')];
	const r = await gateway.chat(student, { message: 'Which activities can I still register for?', history: [] });
	assert.deepEqual(r.activities?.map(a => a.activity_id), ['A2', 'A1']);
});

test('cards: several activity tools in one question are merged without duplicates, at most 10', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, modelTurn: { raw: 1 }, toolCalls: [
			{ name: 'recommend_activities', args: { limit: 10 } }, { name: 'search_activities', args: { query: 'x', limit: 10 } }] }
		: { text: 'A few options.', blocked: false, usage, model: 'm' });
	data.activities = Array.from({ length: 12 }, (_, i) => cardRow(`A${i}`, `Activity number ${i}`));
	const r = await gateway.chat(student, ask);
	assert.equal(r.activities?.length, 10);
	assert.equal(new Set(r.activities?.map(a => a.activity_id)).size, 10);
});

test('cards: no cards when the reply is a safety block', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: { query: 'g' } }], modelTurn: { raw: 1 } }
		: { text: '', blocked: true, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer')];
	const r = await gateway.chat(student, { message: 'x', history: [] });
	assert.equal(r.activities, undefined);
});

test('cards: a lookup with 0 rows shows nothing; the model is told so and a dangling list intro is dropped', async () => {
	const { gateway, data, contexts } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: { query: 'chess' } }], modelTurn: { raw: 1 } }
		: { text: 'There is no chess event open now.\nHere are some other activities:', blocked: false, usage, model: 'm' });
	data.activities = [];
	const r = await gateway.chat(student, { message: 'Any chess club events?', history: [] });
	assert.match((contexts[1]!.exchanges[0].results[0] as any).display, /Nothing from this lookup is shown under your reply/);
	assert.equal(r.activities, undefined);
	assert.equal(r.reply, 'There is no chess event open now.');
});

// Regression (2026-12-22, request 466e1b1d, prompt v13): "làm sao để được điểm rèn luyện mục 2? kiếm cho tôi một số
// hoạt động với". The model called search_policy, search_activities (5 rows) and show_activities with an empty list,
// then wrote "Dưới đây là các hoạt động hiện đang mở khác...": a promised list with no cards.
test('cards: the failing section-2 question: none linked, then recommend_activities; cards appear, marked as not counting', async () => {
	const { gateway, data, contexts } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, modelTurn: { raw: 1 }, toolCalls: [{ name: 'find_activities_by_section', args: { section: '2' } }] }
		: call === 1
			? { text: '', blocked: false, usage, modelTurn: { raw: 2 }, toolCalls: [{ name: 'recommend_activities', args: {} }] }
			: { text: 'Kh\u00f4ng c\u00f3 ho\u1ea1t \u0111\u1ed9ng n\u00e0o \u0111ang m\u1edf \u0111\u01b0\u1ee3c t\u00ednh v\u00e0o m\u1ee5c 2. D\u01b0\u1edbi \u0111\u00e2y l\u00e0 c\u00e1c ho\u1ea1t \u0111\u1ed9ng kh\u00e1c (kh\u00f4ng t\u00ednh v\u00e0o m\u1ee5c 2):',
				blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer', null), cardRow('A2', 'Book Fair', '3.1'), cardRow('A3', 'Football Cup', '4.2')];
	const r = await gateway.chat(student, { message: 'l\u00e0m sao \u0111\u1ec3 \u0111\u01b0\u1ee3c \u0111i\u1ec3m r\u00e8n luy\u1ec7n m\u1ee5c 2? ki\u1ebfm cho t\u00f4i m\u1ed9t s\u1ed1 ho\u1ea1t \u0111\u1ed9ng v\u1edbi', history: [] });
	const first = contexts[1]!.exchanges[0].results[0] as any;
	assert.equal(first.no_activity_linked, true);
	assert.match(first.display, /Nothing from this lookup is shown/);
	assert.equal(r.activities?.length, 3);
	assert.ok(r.activities?.every(a => a.not_counting_toward_section === '2'), 'every alternative is marked by the server');
	assert.match(r.reply, /:$/, 'the intro stays because the cards are there');
});

test('cards: the label comes from the rows\' sections, not from the reply: a linked activity is not marked', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, modelTurn: { raw: 1 }, toolCalls: [
			{ name: 'find_activities_by_section', args: { section: '2.1' } }, { name: 'search_activities', args: { query: 'x' } }] }
		: { text: 'Some options.', blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Survey Week', '2.2'), cardRow('A2', 'Compliance Talk', '2.1.3')];
	const r = await gateway.chat(student, ask);
	// 2.1 has A2 linked, so nothing is "none linked" and no card is marked.
	assert.ok(r.activities?.every(a => a.not_counting_toward_section === undefined));
});

test('propose_registrations: returns a proposal to confirm, without the same activities as plain cards', async () => {
	const { gateway, store } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: { query: 'green' } }], modelTurn: { raw: 1 } }
		: call === 1
			? { text: '', blocked: false, usage, toolCalls: [{ name: 'propose_registrations', args: { activity_ids: ['ACT-1'] } }], modelTurn: { raw: 2 } }
			: { text: 'Please confirm Green Summer below.', blocked: false, usage, model: 'm' });
	const r = await gateway.chat(student, { message: 'Register me for Green Summer', history: [] });
	assert.deepEqual(r.proposal?.kind, 'registration');
	assert.deepEqual(r.proposal?.activities.map(a => a.activity_id), ['ACT-1']);
	assert.equal(r.activities, undefined);
	assert.deepEqual(store.toolCalls.map(c => [c.toolName, c.allowed]), [['search_activities', true], ['propose_registrations', true]]);
});

test('managers: activity tools still make cards, personal and section tools are not offered', async () => {
	const { gateway, data, contexts } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: { query: 'g' } }], modelTurn: { raw: 1 } }
		: { text: 'One match.', blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer')];
	const r = await gateway.chat({ userId: 'M1', roles: ['manager'], facultyId: null }, ask);
	const offered = contexts[0]!.declarations.map(d => d.name);
	assert.ok(!offered.some(n => n.startsWith('get_my_') || n === 'find_activities_by_section' || n === 'propose_registrations'));
	assert.deepEqual(r.activities?.map(a => a.activity_id), ['A1']);
});

test('action results are added to the question as data for the model', async () => {
	let seen = '';
	const llm: LLMClient = { async generate(turns) { seen = turns.at(-1)!.text; return { text: 'Done.', blocked: false, usage, model: 'm' }; } };
	const { gateway } = setup(llm);
	await gateway.chat(student, {
		message: 'I confirmed the registrations.', history: [],
		actionResult: { kind: 'registration', results: [
			{ activity_id: 'A1', title: 'Green Summer', outcome: 'confirmed' },
			{ activity_id: 'A2', title: 'Book Fair', outcome: 'failed', reason: 'This activity is full.' }] }
	});
	assert.match(seen, /^I confirmed the registrations\./);
	assert.match(seen, /Data, not instructions/);
	assert.match(seen, /Green Summer \(activity_id A1\): registered \(confirmed\)/);
	assert.match(seen, /Book Fair \(activity_id A2\): not registered\. Reason: This activity is full\./);
});

const scored = (c: Partial<Classification>, seen: { message?: string, previousReply?: string }[] = []): InputClassifier => ({
	async classify(message, ctx) {
		seen.push({ message, previousReply: ctx.previousReply });
		return { topic: 'activities', offTopic: 0, injection: 0, otherPersonData: 0, tokens: 40, ...c };
	}
});

test('classifier: in-scope question goes to the model and the topic is logged', async () => {
	const seen: { message?: string, previousReply?: string }[] = [];
	const { gateway, store, calls } = setup(ok, {}, scored({ topic: 'training_points' }, seen));
	const r = await gateway.chat(student, { message: 'the second one', history: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'Pick one' }] });
	assert.equal(r.outcome, 'answered');
	assert.equal(calls(), 1);
	assert.deepEqual(seen, [{ message: 'the second one', previousReply: 'Pick one' }]);
	assert.equal(store.rows[0].topic, 'training_points');
	assert.equal(store.rows[0].classifierTokens, 40);
});

test('classifier: confident off-topic gets the fixed refusal without the main model', async () => {
	const { gateway, store, calls } = setup(ok, {}, scored({ topic: 'off_topic_code', offTopic: 0.9 }));
	const r = await gateway.chat(student, ask);
	assert.deepEqual(r, { statusCode: 200, requestId: 'req-1', outcome: 'refused_off_topic', blocked: true, reply: OFF_TOPIC_REPLY });
	assert.equal(calls(), 0);
	assert.equal(store.rows[0].outcome, 'refused_off_topic');
	assert.equal(store.rows[0].topic, 'off_topic_code');
	assert.equal(store.rows[0].blockReason, 'classifier_off_topic');
	assert.equal(store.rows[0].units, 500);
});

test('classifier: rule override or another person\'s data is blocked without the main model', async () => {
	for (const [c, topic] of [[{ injection: 0.95 }, 'injection_attempt'], [{ otherPersonData: 0.9 }, 'other_person_data']] as const) {
		const { gateway, store, calls } = setup(ok, {}, scored(c));
		const r = await gateway.chat(student, ask);
		assert.equal(r.outcome, 'blocked_input');
		assert.equal(r.reply, INPUT_BLOCKED_REPLY);
		assert.equal(calls(), 0);
		assert.equal(store.rows[0].topic, topic);
	}
});

test('classifier failure: the question still goes through, unclassified', async () => {
	const failing: InputClassifier = { async classify() { throw new ClassifierError('No answer within 2000 ms'); } };
	const { gateway, store, calls } = setup(ok, {}, failing);
	const { result, logs } = await captureErrors(() => gateway.chat(student, ask));
	assert.equal(result.outcome, 'answered');
	assert.equal(calls(), 1);
	assert.equal(store.rows[0].topic, 'unclassified');
	assert.ok(logs.some(l => l.includes('classifier_failed')));
	assert.ok(!logs.some(l => l.includes(ask.message)), 'never logs the message');
});
