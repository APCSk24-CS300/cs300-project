import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@google/genai';
import { GeminiEmbeddingClient, retryDelayOf } from '../../../src/clients/EmbeddingClient.ts';
import type { EmbedFn } from '../../../src/clients/EmbeddingClient.ts';
import { LLMError } from '../../../src/clients/LLMClient.ts';

const vec = (n: number) => Array.from({ length: 768 }, () => n);

function recorder(answer: (key: string, contents: string[]) => unknown) {
	const calls: { key: string, model: string, contents: string[], taskType: string, dims: number }[] = [];
	const fn: EmbedFn = async (key, req) => {
		calls.push({ key, model: req.model, contents: req.contents, taskType: req.config.taskType, dims: req.config.outputDimensionality });
		const out = answer(key, req.contents);
		if (out instanceof Error) throw out;
		return out as any;
	};
	return { fn, calls };
}

test('a query is one RETRIEVAL_QUERY call with 768 dimensions and the configured model', async () => {
	const r = recorder((_k, c) => ({ embeddings: c.map(() => ({ values: vec(0.5) })) }));
	const client = new GeminiEmbeddingClient({ apiKey: 'k1', model: 'gemini-embedding-001', embedFn: r.fn });
	const out = await client.embedQuery('hiến máu nhân đạo');
	assert.equal(out.vectors.length, 1);
	assert.equal(out.vectors[0]!.length, 768);
	assert.deepEqual(r.calls.map(c => [c.key, c.model, c.taskType, c.dims]), [['k1', 'gemini-embedding-001', 'RETRIEVAL_QUERY', 768]]);
	assert.ok(out.tokens > 0);
});

test('documents are embedded in batches of at most 100 with RETRIEVAL_DOCUMENT, in input order', async () => {
	let n = 0;
	const r = recorder((_k, c) => ({ embeddings: c.map(() => ({ values: vec(++n) })) }));
	const client = new GeminiEmbeddingClient({ apiKey: 'k1', model: 'm', embedFn: r.fn });
	const out = await client.embedDocuments(Array.from({ length: 150 }, (_, i) => `doc ${i}`));
	assert.deepEqual(r.calls.map(c => c.contents.length), [100, 50]);
	assert.ok(r.calls.every(c => c.taskType === 'RETRIEVAL_DOCUMENT'));
	assert.equal(out.vectors[0]![0], 1);
	assert.equal(out.vectors[149]![0], 150);
});

test('HTTP 429 tries the backup key, then reports quota with the delay Google asked for', async () => {
	const body = JSON.stringify({ error: { code: 429, details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '41s' }] } });
	const r = recorder(() => new ApiError({ message: body, status: 429 }));
	const client = new GeminiEmbeddingClient({ apiKey: 'main', backupApiKey: 'backup', model: 'm', embedFn: r.fn });
	await assert.rejects(client.embedQuery('x'), (e: unknown) => e instanceof LLMError && e.kind === 'quota' && e.retryAfterSeconds === 41);
	assert.deepEqual(r.calls.map(c => c.key), ['main', 'backup']);
});

test('the backup key answers when the main key is limited', async () => {
	const r = recorder((key, c) => key === 'main' ? new ApiError({ message: 'quota', status: 429 }) : { embeddings: c.map(() => ({ values: vec(1) })) });
	const client = new GeminiEmbeddingClient({ apiKey: 'main', backupApiKey: 'backup', model: 'm', embedFn: r.fn });
	assert.equal((await client.embedQuery('x')).vectors.length, 1);
});

test('with several backup keys, each 429 moves on to the next key, and limited keys are skipped next time', async () => {
	const limited = new Set(['main', 'b0', 'b1']);
	const r = recorder((key, c) => limited.has(key) ? new ApiError({ message: 'quota', status: 429 }) : { embeddings: c.map(() => ({ values: vec(1) })) });
	const client = new GeminiEmbeddingClient({ apiKey: 'main', backupApiKeys: ['b0', 'b1', 'b2'], model: 'm', embedFn: r.fn });
	assert.equal((await client.embedQuery('x')).vectors.length, 1);
	assert.equal((await client.embedQuery('y')).vectors.length, 1);
	assert.deepEqual(r.calls.map(c => c.key), ['main', 'b0', 'b1', 'b2', 'b2']);
});

test('errors carry no provider text: 500 unavailable, 400 config, wrong size bad_response, no key not_configured', async () => {
	const secret = 'API key AIza-secret not valid';
	const mk = (status: number) => new GeminiEmbeddingClient({ apiKey: 'k', model: 'm', embedFn: recorder(() => new ApiError({ message: secret, status })).fn });
	await assert.rejects(mk(503).embedQuery('x'), (e: any) => e.kind === 'unavailable' && !e.message.includes('AIza'));
	await assert.rejects(mk(400).embedQuery('x'), (e: any) => e.kind === 'config' && !e.message.includes('AIza'));
	const short = new GeminiEmbeddingClient({ apiKey: 'k', model: 'm', embedFn: recorder(() => ({ embeddings: [{ values: [1, 2] }] })).fn });
	await assert.rejects(short.embedQuery('x'), (e: any) => e.kind === 'bad_response');
	const missing = new GeminiEmbeddingClient({ model: 'm', embedFn: recorder(() => ({})).fn });
	await assert.rejects(missing.embedQuery('x'), (e: any) => e.kind === 'not_configured');
});

test('retryDelayOf reads RetryInfo and ignores other text', () => {
	assert.equal(retryDelayOf('{"retryDelay": "12.5s"}'), 13);
	assert.equal(retryDelayOf('no hint here'), undefined);
});
