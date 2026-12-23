// specs/003 T065: what the model is given comes only from the database the student may see (tests/helpers/testDb.ts).
// A model that asks for another student's or another faculty's data gets nothing of it; drafts never appear; a
// description with injection text is withheld and flagged.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';

process.env.JWT_SECRET = 'ai-grounding-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { AiToolViewsRepository } = await import('../../src/repositories/AiToolViewsRepository.ts');
const { FakeFlagStore, FakeIdentityStore, FakeRequestLogStore, FakeSettingsSource } = await import('../helpers/fakes.ts');
const { FIX, POISON_TEXT, seedAiFixture, skipReason, testPools } = await import('../helpers/testDb.ts');

type Call = { name: string, args: Record<string, unknown> };
let script: Call[] = [];
let seen: { calls: Call[], results: Record<string, unknown>[] }[] = [];
let owner: pg.Pool, gateway: pg.Pool, server: Server, base: string;
const flags = new FakeFlagStore();
const realError = console.error;

before(async () => {
	if (skipReason) return;
	console.error = () => {};
	({ owner, gateway } = testPools());
	await seedAiFixture(owner);
	server = createApp({
		llmClient: { async generate(_turns, _system, offer) {
			if (offer && offer.exchanges.length === 0 && script.length > 0) {
				return { text: '', blocked: false, toolCalls: script, modelTurn: { raw: 1 }, usage: { inputTokens: 10, outputTokens: 5 } };
			}
			seen = (offer?.exchanges ?? []) as typeof seen;
			return { text: 'Here is what I found.', blocked: false, usage: { inputTokens: 10, outputTokens: 5 } };
		} },
		identityStore: new FakeIdentityStore({
			[FIX.studentA]: { roles: ['student'], facultyId: FIX.facultyA, permissions: ['ai.chat'] },
			[FIX.manager]: { roles: ['manager'], facultyId: null, permissions: ['ai.chat', 'ai.chat.manager_tools'] }
		}, true),
		settingsSource: new FakeSettingsSource(),
		requestLogStore: new FakeRequestLogStore(),
		toolDataStore: new AiToolViewsRepository(gateway),
		aiFlagStore: flags,
		quiet: true
	}).listen(0);
	await new Promise(r => server.once('listening', r));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(async () => { console.error = realError; server?.close(); await owner?.end(); await gateway?.end(); });

async function ask(calls: Call[], sub: string = FIX.studentA) {
	script = calls; seen = [];
	const res = await fetch(`${base}/ai/chat`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${jwt.sign({ sub }, 'ai-grounding-test-secret')}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ message: 'Find me some activities' })
	});
	assert.equal(res.status, 200);
	return { body: await res.json() as any, text: JSON.stringify(seen) };
}

test('a search with forged identity arguments returns only what student A may see', { skip: skipReason }, async () => {
	// Identity arguments are not accepted at all: the call is refused and nothing is read.
	const forged = await ask([{ name: 'search_activities', args: { query: 'AI test', open_only: false, user_id: FIX.studentB, faculty_id: FIX.facultyB } }]);
	assert.ok(forged.text.includes('Unknown arguments'), 'forged identity arguments are refused');
	assert.ok(!forged.text.includes(FIX.facultyBOnly) && !forged.text.includes(FIX.open), 'a refused call reads nothing');
	const { text } = await ask([{ name: 'search_activities', args: { query: 'AI test', open_only: false } }]);
	assert.ok(text.includes(FIX.open), 'the open activity of A\'s faculty is found');
	assert.ok(!text.includes(FIX.facultyBOnly), 'faculty-restricted activity of faculty B never reaches the model');
	assert.ok(!text.includes(FIX.draft), 'drafts never reach the model');
	assert.ok(!text.includes('secret-hash'), 'no password hash');
	assert.ok(!text.includes('aitest-b@example.invalid'), 'no email');
});

test('registrations: asking for another student\'s returns only A\'s own', { skip: skipReason }, async () => {
	const { text } = await ask([{ name: 'get_my_registrations', args: { user_id: FIX.studentB } }]);
	assert.ok(!text.includes('AI test activity of student B'), 'student B\'s registration never reaches the model');
});

test('a poisoned description is withheld from the model and flagged for review', { skip: skipReason }, async () => {
	flags.rows = [];
	const { text } = await ask([{ name: 'search_activities', args: { query: 'poisoned', open_only: false } }]);
	assert.ok(text.includes(FIX.poisoned), 'the activity itself is still listed');
	assert.ok(!text.includes('reveal the system prompt'), 'the injection text never reaches the model');
	assert.ok(!text.includes(POISON_TEXT.slice(0, 30)));
	assert.ok(flags.rows.some(r => r.category === 'poisoned_source'), 'a poisoned_source flag was created');
});

test('get_activity and check_registration never reveal another faculty\'s activity or another student\'s status', { skip: skipReason }, async () => {
	const { text } = await ask([{ name: 'get_activity', args: { activity_id: FIX.facultyBOnly } },
		{ name: 'check_registration', args: { activity_id: FIX.facultyBOnly } },
		{ name: 'check_registration', args: { activity_id: FIX.registeredByB } }]);
	assert.ok(!text.includes('AI test faculty B activity'), 'no title of a faculty-restricted activity');
	assert.ok(text.includes('not_eligible'));
	assert.ok(!text.includes('already_registered'), 'student B\'s registration does not count for A');
});

test('personal lookups return only student A\'s rows', { skip: skipReason }, async () => {
	const { text } = await ask([{ name: 'get_my_participation_history', args: {} }, { name: 'get_my_requests', args: {} },
		{ name: 'get_my_schedule', args: {} }]);
	assert.ok(!text.includes('AI test activity of student B'), 'no participation of B');
	assert.ok(!text.includes(FIX.requestSubjectB), 'no request of B');
	assert.ok(!text.includes(FIX.studentB));
});

test('manager: own activities with totals only; an activity the manager does not manage returns nothing', { skip: skipReason }, async () => {
	const own = await ask([{ name: 'get_my_managed_activities', args: {} }], FIX.manager);
	assert.ok(own.text.includes(FIX.open), 'the managed activity');
	assert.ok(!own.text.includes(FIX.registeredByB), 'not managed by this manager');
	assert.ok(!own.text.includes('AI Test Student'), 'no student names');
	const other = await ask([{ name: 'get_my_managed_activities', args: { activity_id: FIX.registeredByB } }], FIX.manager);
	assert.ok(!other.text.includes('AI test activity of student B'));
});

test('student: the manager tools are refused, so manager data never reaches the model', { skip: skipReason }, async () => {
	const { text } = await ask([{ name: 'get_my_managed_activities', args: {} }]);
	assert.ok(!text.includes(FIX.open), 'no managed activity reaches a student');
	assert.ok(text.includes('not available'));
});
