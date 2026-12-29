// specs/003 T053, FR-031: the text of a question or answer that is not flagged is stored nowhere: not in the request
// log, the tool-call log, the usage bars, the per-user limits, the flags or notifications, and not through the signed
// history of a follow-up. A flagged question is the control: its (redacted) text must show up, so the scan works.
// Part 1 uses in-memory stores and always runs; part 2 scans every text column of a real throwaway database
// (tests/helpers/testDb.ts) and skips without one. The 428 notice half of T053 was dropped (design 7.1).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import type { LLMClient } from '../../src/clients/LLMClient.ts';

process.env.JWT_SECRET = 'ai-no-content-test-secret';
process.env.AI_HISTORY_SECRET = 'ai-no-content-history-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const {
	FakeFlagHistory, FakeFlagStore, FakeIdentityStore, FakeRequestLogStore, FakeSettingsSource, FakeToolDataStore, FakeUsageWindowStore,
	FakeUserQuotaStore
} = await import('../helpers/fakes.ts');
const { AiRequestLogRepository } = await import('../../src/repositories/AiRequestLogRepository.ts');
const { AiFlagRepository } = await import('../../src/repositories/AiFlagRepository.ts');
const { AiUsageWindowRepository } = await import('../../src/repositories/AiUsageWindowRepository.ts');
const { AiUserQuotaRepository } = await import('../../src/repositories/AiUserQuotaRepository.ts');
const { AiToolViewsRepository } = await import('../../src/repositories/AiToolViewsRepository.ts');
const { FIX, seedAiFixture, skipReason, testPools } = await import('../helpers/testDb.ts');

/** Words that appear only in the question, the model's search words and the answer: any stored copy is a leak. */
const QUESTION = 'Quokkazebra question: which marsupial activities give section 2 points';
const SEARCH_WORDS = 'quokkazebra marsupial activities';
const ANSWER = 'Platypusanswer: try the library volunteering.';
const MARKERS = ['quokkazebra', 'marsupial', 'platypusanswer'];
const leaked = (text: string) => MARKERS.filter(m => text.toLowerCase().includes(m));

let injection = 0;
const llm: LLMClient = {
	async generate(_turns, _system, offer) {
		if (offer && offer.exchanges.length === 0) {
			// The model copies the question into a search, as real models often do.
			return { text: '', blocked: false, toolCalls: [{ name: 'search_activities', args: { query: SEARCH_WORDS, open_only: true } }],
				modelTurn: { raw: 1 }, usage: { inputTokens: 10, outputTokens: 5 } };
		}
		return { text: ANSWER, blocked: false, usage: { inputTokens: 10, outputTokens: 5 }, model: 'm' };
	}
};
const classifier = { async classify() { return { topic: 'activities', offTopic: 0, injection, otherPersonData: 0, tokens: 5 }; } };
const realError = console.error;
const sign = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'ai-no-content-test-secret')}`, 'Content-Type': 'application/json' });

async function chat(base: string, sub: string, body: unknown) {
	const res = await fetch(`${base}/ai/chat`, { method: 'POST', headers: sign(sub), body: JSON.stringify(body) });
	assert.equal(res.status, 200);
	return (await res.json() as any).payload.data;
}

/** Asks the question, then a follow-up carrying the signed answer as history; returns the request ids. */
async function askTwice(base: string, sub: string): Promise<string[]> {
	const first = await chat(base, sub, { message: QUESTION });
	assert.equal(first.blocked, false);
	assert.equal(first.reply, ANSWER);
	const second = await chat(base, sub, { message: `${QUESTION} again`, history: [
		{ role: 'user', text: QUESTION }, { role: 'assistant', text: first.reply, signature: first.signature }] });
	assert.equal(second.blocked, false);
	assert.equal(second.flagged, false);
	return [first.request_id, second.request_id];
}

// ---------------------------------------------------------------------------------------------------------------
// Part 1: every store the chat writes to, in memory.

const logStore = new FakeRequestLogStore();
const flagStore = new FakeFlagStore();
const quotas = new FakeUserQuotaStore(), usage = new FakeUsageWindowStore(), flagHistory = new FakeFlagHistory();
const notifications: unknown[] = [];
let server: Server, base: string;

before(async () => {
	console.error = () => {};
	server = createApp({
		llmClient: llm, classifier,
		identityStore: new FakeIdentityStore(),
		settingsSource: new FakeSettingsSource({ 'ai.limit.5h.student': '100000', 'ai.limit.week.student': '500000' }),
		requestLogStore: logStore,
		toolDataStore: new FakeToolDataStore(),
		aiFlagStore: flagStore,
		aiLimits: { quotas, usage, flagHistory },
		notificationStore: { async queueMany(inputs: unknown[]) { notifications.push(...inputs); return inputs.length; } } as any,
		quiet: true
	}).listen(0);
	await new Promise(r => server.once('listening', r));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server?.close(); });

test('T053: an answered question and its follow-up leave no question, search or answer text in any store', async () => {
	injection = 0;
	await askTwice(base, 'student-1');
	assert.equal(logStore.rows.length, 2, 'one log row per question');
	assert.ok(logStore.toolCalls.length >= 1, 'the tool call was logged');
	assert.equal(logStore.toolCalls[0]!.arguments.open_only, true, 'structured arguments are kept');
	assert.match(String(logStore.toolCalls[0]!.arguments.query), /^\[text: \d+ chars\]$/, 'the search words are not');
	const stored = JSON.stringify({ log: logStore.rows, tools: logStore.toolCalls, usage: usage.rows, charges: usage.charges,
		quotas: quotas.rows, flags: flagStore.rows, notifications });
	assert.deepEqual(leaked(stored), []);
	assert.equal(flagStore.rows.length, 0);
});

test('T053 control: a flagged question is the only thing stored, redacted, so the scan above can see text', async () => {
	injection = 1;
	try {
		const r = await chat(base, 'student-2', { message: QUESTION });
		assert.equal(r.blocked, true);
		assert.equal(r.flagged, true);
		assert.ok(leaked(JSON.stringify(flagStore.rows)).includes('quokkazebra'), 'the flag keeps the question for review');
		assert.deepEqual(leaked(JSON.stringify({ log: logStore.rows, tools: logStore.toolCalls })), [], 'the log still has no text');
	} finally {
		injection = 0;
	}
});

// ---------------------------------------------------------------------------------------------------------------
// Part 2: a real database. After an answered question and a follow-up, no text, JSON or array column of any table
// contains the question, the search words or the answer.

test('T053 (PostgreSQL): no column of any table holds the text of an unflagged question or answer', { skip: skipReason }, async () => {
	const { owner, gateway } = testPools();
	let pgServer: Server | undefined;
	const requestIds: string[] = [];
	try {
		await seedAiFixture(owner);
		const requestLog = new AiRequestLogRepository(gateway);
		pgServer = createApp({
			llmClient: llm, classifier,
			identityStore: new FakeIdentityStore({ [FIX.studentA]: { roles: ['student'], facultyId: FIX.facultyA, permissions: ['ai.chat'] } }, true),
			settingsSource: new FakeSettingsSource({ 'ai.limit.5h.student': '100000', 'ai.limit.week.student': '500000' }),
			requestLogStore: requestLog,
			toolDataStore: new AiToolViewsRepository(gateway),
			aiFlagStore: new AiFlagRepository(gateway),
			aiLimits: { quotas: new AiUserQuotaRepository(gateway), usage: new AiUsageWindowRepository(gateway), flagHistory: requestLog },
			quiet: true
		}).listen(0);
		await new Promise(r => pgServer!.once('listening', r));
		const pgBase = `http://127.0.0.1:${(pgServer.address() as AddressInfo).port}/api/v1`;
		injection = 0;
		requestIds.push(...await askTwice(pgBase, FIX.studentA));

		const logged = await owner.query('SELECT count(*)::int AS n FROM "AiRequestLog" WHERE request_id = ANY($1::uuid[])', [requestIds]);
		assert.equal(logged.rows[0].n, 2, 'both questions were logged, so the scan below looks at real rows');
		const columns = await owner.query<{ table_name: string, column_name: string }>(
			`SELECT c.table_name, c.column_name FROM information_schema.columns c
			 JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
			 WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
			   AND c.data_type IN ('text', 'character varying', 'character', 'json', 'jsonb', 'ARRAY')`);
		const hits: string[] = [];
		for (const { table_name, column_name } of columns.rows) {
			const q = `SELECT count(*)::int AS n FROM public.${JSON.stringify(table_name)} WHERE lower(${JSON.stringify(column_name)}::text) LIKE ANY($1)`;
			const { rows } = await owner.query(q, [MARKERS.map(m => `%${m}%`)]);
			if (rows[0].n > 0) hits.push(`${table_name}.${column_name}`);
		}
		assert.deepEqual(hits, [], 'question or answer text found in these columns');
	} finally {
		if (requestIds.length > 0) {
			await owner.query('DELETE FROM "AiToolCall" WHERE request_id = ANY($1::uuid[])', [requestIds]);
			await owner.query('DELETE FROM "AiRequestLog" WHERE request_id = ANY($1::uuid[])', [requestIds]);
		}
		pgServer?.close();
		await owner.end();
		await gateway.end();
	}
});
