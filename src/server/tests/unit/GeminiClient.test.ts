import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GeminiClient } from '../../src/clients/GeminiClient.ts';
import { LLMError } from '../../src/clients/LLMClient.ts';

const KEY = 'AIzaSECRET-TEST-KEY';
const turns = [
	{ role: 'user' as const, text: 'Which clubs?' },
	{ role: 'assistant' as const, text: 'Two clubs.' },
	{ role: 'user' as const, text: 'Tell me about the second' }
];

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function client(fetchFn: typeof fetch, apiKey: string | undefined = KEY, timeoutMs = 1000) {
	return new GeminiClient({ apiKey, model: 'test-model', timeoutMs, fetchFn });
}

async function kindOf(p: Promise<unknown>): Promise<{ kind: string, message: string }> {
	try { await p; } catch (e) {
		assert.ok(e instanceof LLMError, 'must throw LLMError');
		return { kind: e.kind, message: e.message };
	}
	assert.fail('expected an LLMError');
}

test('sends system instruction, mapped roles in order, key in header (not URL)', async () => {
	let url = '', init: any;
	const c = client(async (u, i) => {
		url = String(u); init = i;
		return jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'The second club is...' }] } }] });
	});
	const result = await c.generate(turns, 'SYSTEM');

	assert.equal(result.text, 'The second club is...');
	assert.equal(result.blocked, false);
	assert.ok(url.endsWith('/models/test-model:generateContent'));
	assert.ok(!url.includes(KEY));
	assert.equal(init.headers['x-goog-api-key'], KEY);
	const body = JSON.parse(init.body);
	assert.equal(body.systemInstruction.parts[0].text, 'SYSTEM');
	assert.deepEqual(body.contents.map((c: any) => c.role), ['user', 'model', 'user']);
	assert.equal(body.contents[2].parts[0].text, 'Tell me about the second');
});

test('joins several text parts', async () => {
	const c = client(async () => jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] } }] }));
	assert.equal((await c.generate(turns, 'S')).text, 'ab');
});

test('missing key -> not_configured, without calling fetch', async () => {
	let called = false;
	const c = client(async () => { called = true; return jsonResponse(200, {}); }, '');
	assert.equal((await kindOf(c.generate(turns, 'S'))).kind, 'not_configured');
	assert.equal(called, false);
});

test('maps HTTP statuses', async () => {
	const cases: [number, string][] = [[429, 'quota'], [500, 'unavailable'], [503, 'unavailable'], [400, 'config'], [401, 'config'], [403, 'config'], [404, 'config']];
	for (const [status, kind] of cases) {
		const c = client(async () => jsonResponse(status, { error: { message: `secret detail ${KEY}` } }));
		const err = await kindOf(c.generate(turns, 'S'));
		assert.equal(err.kind, kind, `status ${status}`);
		assert.ok(!err.message.includes(KEY) && !err.message.includes('secret detail'));
	}
});

test('network failure -> unavailable', async () => {
	const c = client(async () => { throw new TypeError('fetch failed'); });
	assert.equal((await kindOf(c.generate(turns, 'S'))).kind, 'unavailable');
});

test('no answer in time -> timeout', async () => {
	const c = client((_u, init) => new Promise((_res, rej) => {
		(init as any).signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
	}), KEY, 30);
	assert.equal((await kindOf(c.generate(turns, 'S'))).kind, 'timeout');
});

test('unreadable or empty answers -> bad_response', async () => {
	assert.equal((await kindOf(client(async () => new Response('not json', { status: 200 })).generate(turns, 'S'))).kind, 'bad_response');
	assert.equal((await kindOf(client(async () => jsonResponse(200, {})).generate(turns, 'S'))).kind, 'bad_response');
	assert.equal((await kindOf(client(async () => jsonResponse(200, { candidates: [{ content: { parts: [{ text: '  ' }] } }] })).generate(turns, 'S'))).kind, 'bad_response');
});

test('safety blocks -> blocked result, not an error', async () => {
	const a = client(async () => jsonResponse(200, { promptFeedback: { blockReason: 'SAFETY' } }));
	assert.equal((await a.generate(turns, 'S')).blocked, true);
	const b = client(async () => jsonResponse(200, { candidates: [{ finishReason: 'SAFETY' }] }));
	assert.equal((await b.generate(turns, 'S')).blocked, true);
});

test('reports token usage, counting thinking tokens as output, and the model', async () => {
	const c = client(async () => jsonResponse(200, {
		candidates: [{ content: { parts: [{ text: 'Hi' }] } }],
		usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 12, thoughtsTokenCount: 8 }
	}));
	const result = await c.generate(turns, 'S');
	assert.deepEqual(result.usage, { inputTokens: 40, outputTokens: 20 });
	assert.equal(result.model, 'test-model');
});

test('missing usageMetadata leaves usage undefined', async () => {
	const c = client(async () => jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'Hi' }] } }] }));
	assert.equal((await c.generate(turns, 'S')).usage, undefined);
});

test('tools: sends declarations, returns tool calls with the raw model turn', async () => {
	let body: any;
	const modelTurn = { role: 'model', parts: [{ functionCall: { name: 'search_activities', args: { query: 'green' } }, thoughtSignature: 'sig' }] };
	const c = client(async (_u, i: any) => {
		body = JSON.parse(i.body);
		return jsonResponse(200, { candidates: [{ content: modelTurn }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5 } });
	});
	const decl = { name: 'search_activities', description: 'd', parameters: { type: 'OBJECT', properties: {} } };
	const r = await c.generate(turns, 'S', { declarations: [decl], exchanges: [] });
	assert.deepEqual(body.tools, [{ functionDeclarations: [decl] }]);
	assert.deepEqual(r.toolCalls, [{ name: 'search_activities', args: { query: 'green' } }]);
	assert.equal(r.text, '');
	assert.deepEqual(r.modelTurn, modelTurn);
	assert.deepEqual(r.usage, { inputTokens: 50, outputTokens: 5 });
});

test('tools: replays earlier rounds as the model turn then functionResponse parts', async () => {
	let body: any;
	const c = client(async (_u, i: any) => {
		body = JSON.parse(i.body);
		return jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'Green Summer is open.' }] } }] });
	});
	const modelTurn = { role: 'model', parts: [{ functionCall: { name: 'search_activities', args: {} }, thoughtSignature: 'sig' }] };
	const r = await c.generate(turns, 'S', {
		declarations: [],
		exchanges: [{ modelTurn, calls: [{ name: 'search_activities', args: {} }], results: [{ rows: [], count: 0 }] }]
	});
	assert.equal(r.text, 'Green Summer is open.');
	assert.equal(body.tools, undefined);                       // no declarations: the model must answer in text
	assert.equal(body.contents.length, turns.length + 2);
	assert.deepEqual(body.contents[3], modelTurn);             // replayed as received (keeps the thought signature)
	assert.deepEqual(body.contents[4], { role: 'user', parts: [{ functionResponse: { name: 'search_activities', response: { rows: [], count: 0 } } }] });
});

test('a 429 on the main key retries once with the backup key, then prefers the backup for a while', async () => {
	const keys: string[] = [];
	const fetchFn = (async (_u: string, init: any) => {
		const key = init.headers['x-goog-api-key'];
		keys.push(key);
		return key === KEY ? jsonResponse(429, {}) : jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
	}) as unknown as typeof fetch;
	const c = new GeminiClient({ apiKey: KEY, backupApiKey: 'BACKUP', model: 'm', timeoutMs: 1000, fetchFn });
	const errors: unknown[] = [];
	const original = console.error;
	console.error = (...a: unknown[]) => { errors.push(a.join(' ')); };
	try {
		assert.equal((await c.generate(turns, 'sys')).text, 'ok');
		assert.equal((await c.generate(turns, 'sys')).text, 'ok');
	} finally {
		console.error = original;
	}
	assert.deepEqual(keys, [KEY, 'BACKUP', 'BACKUP']);
	assert.ok(!errors.join(' ').includes('BACKUP') && !errors.join(' ').includes(KEY), 'never logs a key');
});

test('with several backup keys, each 429 moves on to the next key, and limited keys are skipped next time', async () => {
	const limited = new Set([KEY, 'B0', 'B1']);
	const keys: string[] = [];
	const fetchFn = (async (_u: string, init: any) => {
		const key = init.headers['x-goog-api-key'];
		keys.push(key);
		return limited.has(key) ? jsonResponse(429, {}) : jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
	}) as unknown as typeof fetch;
	const c = new GeminiClient({ apiKey: KEY, backupApiKeys: ['B0', 'B1', 'B2'], model: 'm', timeoutMs: 1000, fetchFn });
	const errors: unknown[] = [];
	const original = console.error;
	console.error = (...a: unknown[]) => { errors.push(a.join(' ')); };
	try {
		assert.equal((await c.generate(turns, 'sys')).text, 'ok');
		assert.equal((await c.generate(turns, 'sys')).text, 'ok');
	} finally {
		console.error = original;
	}
	assert.deepEqual(keys, [KEY, 'B0', 'B1', 'B2', 'B2']);
	const log = errors.join(' ');
	assert.match(log, /key 1 of 4/);
	assert.ok(!['B0', 'B1', 'B2', KEY].some(k => log.includes(k)), 'never logs a key');
});

test('when every key is limited, the quota error carries the wait Google asked for', async () => {
	const retry = { error: { code: 429, details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '25s' }] } };
	const fetchFn = (async () => jsonResponse(429, retry)) as unknown as typeof fetch;
	const c = new GeminiClient({ apiKey: KEY, backupApiKeys: ['B0', 'B1', 'B2'], model: 'm', timeoutMs: 1000, fetchFn });
	const original = console.error;
	console.error = () => {};
	try {
		await assert.rejects(c.generate(turns, 'sys'), (e: unknown) => e instanceof LLMError && e.kind === 'quota' && e.retryAfterSeconds === 25);
	} finally {
		console.error = original;
	}
});

test('a 429 whose body never finishes does not hold up the backup key', async () => {
	let cancelled = false;
	const stalled = () => new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 429 });
	const fetchFn = (async (_u: string, init: any) => init.headers['x-goog-api-key'] === KEY
		? stalled()
		: jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] })) as unknown as typeof fetch;
	const c = new GeminiClient({ apiKey: KEY, backupApiKeys: ['B0'], model: 'm', timeoutMs: 100, fetchFn });
	const original = console.error;
	console.error = () => {};
	const started = Date.now();
	try {
		assert.equal((await c.generate(turns, 'sys')).text, 'ok');
	} finally {
		console.error = original;
	}
	assert.ok(Date.now() - started < 1000, 'moves on within the time limit');
	assert.ok(cancelled, 'the stalled body is released');
});

test('without a backup key, or when both are limited, a 429 is a quota error', async () => {
	const fetchFn = (async () => jsonResponse(429, {})) as unknown as typeof fetch;
	assert.equal((await kindOf(client(fetchFn).generate(turns, 'sys'))).kind, 'quota');
	const original = console.error;
	console.error = () => {};
	try {
		const both = new GeminiClient({ apiKey: KEY, backupApiKey: 'BACKUP', model: 'm', timeoutMs: 1000, fetchFn });
		assert.equal((await kindOf(both.generate(turns, 'sys'))).kind, 'quota');
	} finally {
		console.error = original;
	}
});

test('a refused call logs Google\'s error codes, never its message or the key', async () => {
	const c = client(async () => jsonResponse(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: `API key not valid ${KEY}`,
		details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }] } }));
	const err = await kindOf(c.generate(turns, 'S'));
	assert.equal(err.kind, 'config');
	assert.match(err.message, /HTTP 400 \[INVALID_ARGUMENT API_KEY_INVALID\]/);
	assert.ok(!err.message.includes(KEY) && !err.message.includes('not valid'));
});

test('a refused call with a body that is not JSON still reports the status', async () => {
	const c = client(async () => new Response('<html>nope</html>', { status: 400 }));
	assert.equal((await kindOf(c.generate(turns, 'S'))).message, 'Gemini returned HTTP 400 (check key and model name)');
});
