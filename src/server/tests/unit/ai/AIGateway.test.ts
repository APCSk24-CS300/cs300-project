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
	assert.deepEqual(contexts[0]!.declarations.map(d => d.name).sort(),
		['get_my_registrations', 'propose_registrations', 'search_activities', 'show_activities']);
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
		? { text: '', blocked: false, toolCalls: [{ name: 'search_activities', args: {} }] }
		: { text: 'Here is what I found.', blocked: false });
	const r = await gateway.chat(student, ask);
	assert.equal(r.reply, 'Here is what I found.');
	assert.equal(contexts.length, 4);
	assert.equal(contexts[3]!.declarations.length, 0);
	assert.equal(store.rows[0].toolRounds, 3);
});

test('tools: a failing lookup becomes an error result, not a crash', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, toolCalls: [{ name: 'search_activities', args: {} }] }
		: { text: 'Activity search is unavailable right now.', blocked: false });
	data.fail = true;
	const { result } = await captureErrors(() => gateway.chat(student, ask));
	assert.equal(result.statusCode, 200);
	assert.equal(result.reply, 'Activity search is unavailable right now.');
});

test('tools: administrators are offered no tools', async () => {
	const { gateway, contexts } = setupTools(async () => ({ text: 'Hi', blocked: false }));
	await gateway.chat({ userId: 'A1', roles: ['administrator'], facultyId: null }, ask);
	assert.equal(contexts[0], undefined);
});

test('tools: returns cards only for looked-up activities the reply names, in the order it names them', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: { text: 'Try **Workshop \u201cB\u00fat ph\u00e1\u201d** or Green Summer. Also Made Up Fair.', blocked: false, usage, model: 'm' });
	const row = (id: string, title: string) => ({ activity_id: id, title, category: 'C', organization: 'O', description: null,
		registration_opens_at: null, registration_closes_at: null, seats_left: 1, schedule: [] });
	data.activities = [row('A1', 'Green Summer'), row('A2', 'Workshop "B\u00fat ph\u00e1"'), row('A3', 'Not Mentioned')];
	const r = await gateway.chat(student, { message: 'Which activities can I still register for?', history: [] });
	assert.deepEqual(r.activities?.map(a => a.activity_id), ['A2', 'A1']);
});

test('tools: no cards when the reply is a safety block', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: { text: '', blocked: true, usage, model: 'm' });
	data.activities = [{ activity_id: 'A1', title: 'Green Summer', category: 'C', organization: 'O', description: null,
		registration_opens_at: null, registration_closes_at: null, seats_left: 1, schedule: [] }];
	const r = await gateway.chat(student, { message: 'x', history: [] });
	assert.equal(r.activities, undefined);
});

test('show_activities: the model picks the cards, in its order, instead of title matching', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: call === 1
			? { text: '', blocked: false, usage, toolCalls: [{ name: 'show_activities', args: { activity_ids: ['ACT-2'] } }], modelTurn: { raw: 2 } }
			: { text: 'Green Summer is open, and so is Book Fair.', blocked: false, usage, model: 'm' });
	data.activities.push({ ...data.activities[0], activity_id: 'ACT-2', title: 'Book Fair' });
	const r = await gateway.chat(student, { message: 'What can I join?', history: [] });
	assert.deepEqual(r.activities?.map(a => a.activity_id), ['ACT-2']);   // only what it chose, though both are named
	assert.equal(r.proposal, undefined);
});

// Regression: a reply promised "here are some activities you can register for" but the model never called
// show_activities and named no titles, so no cards appeared (2026-12-22, request 202ba193).
function cardRow(id: string, title: string, section: string | null = null) {
	return { activity_id: id, title, category: 'C', organization: 'O', description: null, registration_opens_at: null,
		registration_closes_at: null, seats_left: 3, schedule: [], category_id: 1, training_section_key: section };
}

test('cards: model forgets show_activities and names no title, so the open search rows are shown in ranking order', async () => {
	const { gateway, data, contexts } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: { text: 'D\u01b0\u1edbi \u0111\u00e2y l\u00e0 m\u1ed9t s\u1ed1 ho\u1ea1t \u0111\u1ed9ng \u0111ang m\u1edf \u0111\u0103ng k\u00fd:', blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer'), cardRow('A2', 'Book Fair'), cardRow('A3', 'Football Cup')];
	const r = await gateway.chat(student, { message: 'ki\u1ebfm cho t\u00f4i m\u1ed9t s\u1ed1 ho\u1ea1t \u0111\u1ed9ng', history: [] });
	const sent = (contexts[1]!.exchanges[0].results[0] as any).rows.map((row: any) => row.activity_id);
	assert.equal(sent.length, 3);
	assert.deepEqual(r.activities?.map(a => a.activity_id), sent, 'the cards follow the order the search returned');
});

test('cards: show_activities with an empty list is an explicit "none fit", so no cards appear', async () => {
	const { gateway, data, store } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: call === 1
			? { text: '', blocked: false, usage, toolCalls: [{ name: 'show_activities', args: { activity_ids: [] } }], modelTurn: { raw: 2 } }
			: { text: 'None of the open activities fit what you asked.', blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer'), cardRow('A2', 'Book Fair')];
	const r = await gateway.chat(student, { message: 'Any chess club events?', history: [] });
	assert.equal(r.activities, undefined);
	assert.deepEqual(store.toolCalls.map(c => [c.toolName, c.allowed]), [['search_activities', true], ['show_activities', true]]);
});

test('cards: titles the reply names still win over the fallback', async () => {
	const { gateway, data } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: { text: 'Book Fair is a good fit.', blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer'), cardRow('A2', 'Book Fair')];
	const r = await gateway.chat(student, ask);
	assert.deepEqual(r.activities?.map(a => a.activity_id), ['A2']);
});

test('cards: no fallback from a search that included closed activities, nor when the search found nothing', async () => {
	const closed = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: { open_only: false } }], modelTurn: { raw: 1 } }
		: { text: 'Here is what ran last month:', blocked: false, usage, model: 'm' });
	closed.data.activities = [cardRow('A1', 'Green Summer')];
	assert.equal((await closed.gateway.chat(student, ask)).activities, undefined);

	const none = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: { text: 'No open activities right now.', blocked: false, usage, model: 'm' });
	none.data.activities = [];
	assert.equal((await none.gateway.chat(student, ask)).activities, undefined);
});

test('cards: a section question where no activity is linked to that section; the model is told each row has no section', async () => {
	const { gateway, data, contexts } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: { text: 'No open activity is linked to section 2. These others are open but do not count toward it.', blocked: false, usage, model: 'm' });
	data.activities = [cardRow('A1', 'Green Summer', null), cardRow('A2', 'Book Fair', '3.1')];
	const r = await gateway.chat(student, { message: 'How do I get section 2 points? Find me some activities.', history: [] });
	const rows = (contexts[1]!.exchanges[0].results[0] as any).rows;
	const byId = Object.fromEntries(rows.map((row: any) => [row.activity_id, row.training_section]));
	assert.deepEqual(byId, { A1: null, A2: '3.1' });
	assert.ok(rows.every((row: any) => !('training_section_key' in row) && !('category_id' in row)));
	assert.equal(r.activities?.length, 2, 'the open activities still appear as cards for the student to choose from');
});

test('propose_registrations: returns a proposal to confirm, without the same activities as plain cards', async () => {
	const { gateway, store } = setupTools(async (_ctx, call) => call === 0
		? { text: '', blocked: false, usage, toolCalls: [{ name: 'search_activities', args: {} }], modelTurn: { raw: 1 } }
		: call === 1
			? { text: '', blocked: false, usage, toolCalls: [{ name: 'propose_registrations', args: { activity_ids: ['ACT-1'] } }], modelTurn: { raw: 2 } }
			: { text: 'Please confirm Green Summer below.', blocked: false, usage, model: 'm' });
	const r = await gateway.chat(student, { message: 'Register me for Green Summer', history: [] });
	assert.deepEqual(r.proposal?.kind, 'registration');
	assert.deepEqual(r.proposal?.activities.map(a => a.activity_id), ['ACT-1']);
	assert.equal(r.activities, undefined);
	assert.deepEqual(store.toolCalls.map(c => [c.toolName, c.allowed]), [['search_activities', true], ['propose_registrations', true]]);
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
