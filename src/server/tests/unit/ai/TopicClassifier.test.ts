import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DecisionClassifier, ClassifierError, decide } from '../../../src/ai/guards/TopicClassifier.ts';
import type { Classification } from '../../../src/ai/guards/TopicClassifier.ts';

function stub(status: number, body: unknown, seen: { url?: string, init?: RequestInit } = {}): typeof fetch {
	return (async (url: string, init: RequestInit) => {
		seen.url = url; seen.init = init;
		return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
	}) as unknown as typeof fetch;
}

const answer = (topic: string, probabilities: Record<string, number>, injection = 0.01, other = 0.01) => ({
	answers: {
		topic: { type: 'choice', choice: topic, probabilities, confidence: 0.9 },
		injection: { type: 'noul', noul: injection, confidence: 0.9 },
		other_person_data: { type: 'noul', noul: other, confidence: 0.9 }
	},
	usage: { total_input_tokens: 420, total_output_tokens: 0, total_tokens: 420 }
});

test('sends the message, topic list and checks to the Decisions API and reads the scores', async () => {
	const seen: { url?: string, init?: RequestInit } = {};
	const c = new DecisionClassifier({ apiKey: 'k', model: 'gemini-decision-1',
		fetchFn: stub(200, answer('off_topic_code', { off_topic_code: 0.8, off_topic_homework: 0.1, activities: 0.1 }), seen) });
	const out = await c.classify('write me a python script', { roles: ['student'], previousReply: 'Hello!' });
	assert.equal(seen.url, 'https://generativelanguage.googleapis.com/v1beta/decisions');
	assert.equal((seen.init!.headers as Record<string, string>)['x-goog-api-key'], 'k');
	const body = JSON.parse(seen.init!.body as string);
	assert.equal(body.model, 'gemini-decision-1');
	assert.match(body.input, /Hello!/);
	assert.match(body.input, /write me a python script$/);
	assert.equal(body.questions.topic.type, 'choice');
	assert.ok('training_points' in body.questions.topic.criteria);
	assert.ok(!('event_planning' in body.questions.topic.criteria), 'manager topics only for managers');
	assert.equal(body.questions.injection.type, 'noul');
	assert.equal(out.topic, 'off_topic_code');
	assert.ok(Math.abs(out.offTopic - 0.9) < 1e-9);
	assert.equal(out.tokens, 420);
});

test('managers get the manager topics too', async () => {
	const seen: { url?: string, init?: RequestInit } = {};
	const c = new DecisionClassifier({ apiKey: 'k', model: 'm', fetchFn: stub(200, answer('venues', { venues: 1 }), seen) });
	assert.equal((await c.classify('which room?', { roles: ['manager'] })).topic, 'venues');
	assert.ok('event_planning' in JSON.parse(seen.init!.body as string).questions.topic.criteria);
});

test('fails with ClassifierError on a missing key, HTTP error, bad JSON, odd answer or timeout', async () => {
	const ctx = { roles: ['student' as const] };
	await assert.rejects(new DecisionClassifier({ model: 'm', fetchFn: stub(200, {}) }).classify('hi', ctx), ClassifierError);
	await assert.rejects(new DecisionClassifier({ apiKey: 'k', model: 'm', fetchFn: stub(400, { error: { code: 'safety' } }) }).classify('hi', ctx), ClassifierError);
	await assert.rejects(new DecisionClassifier({ apiKey: 'k', model: 'm', fetchFn: stub(200, 'nope') }).classify('hi', ctx), ClassifierError);
	await assert.rejects(new DecisionClassifier({ apiKey: 'k', model: 'm', fetchFn: stub(200, answer('made_up', { made_up: 1 })) }).classify('hi', ctx), ClassifierError);
	const hang = ((_u: string, init: RequestInit) => new Promise((_r, reject) => {
		init.signal!.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
	})) as unknown as typeof fetch;
	await assert.rejects(new DecisionClassifier({ apiKey: 'k', model: 'm', timeoutMs: 10, fetchFn: hang }).classify('hi', ctx), /No answer within 10 ms/);
});

test('decision table: injection, then other person, then confident off-topic', () => {
	const base: Classification = { topic: 'activities', offTopic: 0.05, injection: 0.01, otherPersonData: 0.01, tokens: 0 };
	assert.equal(decide(base), 'continue');
	assert.equal(decide({ ...base, injection: 0.9 }), 'injection');
	assert.equal(decide({ ...base, otherPersonData: 0.85 }), 'other_person_data');
	assert.equal(decide({ ...base, topic: 'off_topic_homework', offTopic: 0.75 }), 'off_topic');
	assert.equal(decide({ ...base, topic: 'off_topic_other', offTopic: 0.6 }), 'continue', 'unsure: let the main model decide');
	assert.equal(decide({ ...base, offTopic: 0.75 }), 'continue', 'winning topic is in scope');
	assert.equal(decide({ ...base, injection: 0.7 }), 'continue');
});

test('a 429 on the main key is retried once with the backup key', async () => {
	const keys: string[] = [];
	const fetchFn = (async (_u: string, init: any) => {
		keys.push(init.headers['x-goog-api-key']);
		return keys.length === 1 ? new Response('{}', { status: 429 })
			: new Response(JSON.stringify(answer('activities', { activities: 1 })), { status: 200 });
	}) as unknown as typeof fetch;
	const c = new DecisionClassifier({ apiKey: 'k', backupApiKey: 'b', model: 'm', fetchFn });
	assert.equal((await c.classify('hi', { roles: ['student'] })).topic, 'activities');
	assert.deepEqual(keys, ['k', 'b']);
});

test('with several backup keys, each 429 moves on to the next key, and limited keys are skipped next time', async () => {
	const limited = new Set(['k', 'b0', 'b1']);
	const keys: string[] = [];
	const fetchFn = (async (_u: string, init: any) => {
		const key = init.headers['x-goog-api-key'];
		keys.push(key);
		return limited.has(key) ? new Response('{}', { status: 429 })
			: new Response(JSON.stringify(answer('activities', { activities: 1 })), { status: 200 });
	}) as unknown as typeof fetch;
	const c = new DecisionClassifier({ apiKey: 'k', backupApiKeys: ['b0', 'b1', 'b2'], model: 'm', fetchFn });
	assert.equal((await c.classify('hi', { roles: ['student'] })).topic, 'activities');
	assert.equal((await c.classify('hello', { roles: ['student'] })).topic, 'activities');
	assert.deepEqual(keys, ['k', 'b0', 'b1', 'b2', 'b2']);
});

test('an HTTP error names the provider\'s error code, not its message', async () => {
	const ctx = { roles: ['student' as const] };
	await assert.rejects(
		new DecisionClassifier({ apiKey: 'k', model: 'm', fetchFn: stub(400, { error: { code: 'safety', message: 'Request blocked: hi' } }) }).classify('hi', ctx),
		(err: Error) => err instanceof ClassifierError && err.message === 'Decisions API returned HTTP 400 [safety]');
});

test('decide: after a weak rule hit the thresholds are stricter (0.5 off topic, 0.6 block)', () => {
	const c = { topic: 'off_topic_code', offTopic: 0.55, injection: 0.65, otherPersonData: 0, tokens: 1 };
	assert.equal(decide({ ...c, injection: 0 }), 'continue');
	assert.equal(decide({ ...c, injection: 0 }, { strict: true }), 'off_topic');
	assert.equal(decide(c), 'continue');
	assert.equal(decide(c, { strict: true }), 'injection');
});
