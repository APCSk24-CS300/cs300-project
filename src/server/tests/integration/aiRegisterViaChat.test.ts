// Registering through the assistant (UC-10) end to end on the disposable database (tests/helpers/testDb.ts): the cards
// of a reply, the normal registration endpoint, then a follow-up that carries the reply's signed activity ids. Its own
// app instance, so its chat requests do not share the 10-a-minute limit with aiGrounding.test.ts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';

process.env.JWT_SECRET = 'ai-register-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { AiToolViewsRepository } = await import('../../src/repositories/AiToolViewsRepository.ts');
const { RegistrationRepository } = await import('../../src/repositories/RegistrationRepository.ts');
const { FakeFlagStore, FakeIdentityStore, FakeRequestLogStore, FakeSettingsSource } = await import('../helpers/fakes.ts');
const { FIX, seedAiFixture, skipReason, testPools } = await import('../helpers/testDb.ts');

type Call = { name: string, args: Record<string, unknown> };
let script: Call[] = [];
let lastUserTurn = '';
let owner: pg.Pool, gateway: pg.Pool, server: Server, base: string;
const realError = console.error;

before(async () => {
	if (skipReason) return;
	console.error = () => {};
	({ owner, gateway } = testPools());
	await seedAiFixture(owner);
	server = createApp({
		llmClient: { async generate(turns, _system, offer) {
			lastUserTurn = turns.at(-1)?.text ?? '';
			if (offer && offer.exchanges.length === 0 && script.length > 0) {
				return { text: '', blocked: false, toolCalls: script, modelTurn: { raw: 1 }, usage: { inputTokens: 10, outputTokens: 5 } };
			}
			return { text: 'Tick the ones you want below.', blocked: false, usage: { inputTokens: 10, outputTokens: 5 } };
		} },
		identityStore: new FakeIdentityStore({
			[FIX.studentA]: { roles: ['student'], facultyId: FIX.facultyA, permissions: ['ai.chat', 'registration.create', 'activity.discovery.read'] }
		}, true),
		settingsSource: new FakeSettingsSource(),
		requestLogStore: new FakeRequestLogStore(),
		toolDataStore: new AiToolViewsRepository(gateway),
		registrationStore: new RegistrationRepository(owner),
		aiFlagStore: new FakeFlagStore(),
		quiet: true
	}).listen(0);
	await new Promise(r => server.once('listening', r));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(async () => { console.error = realError; server?.close(); await owner?.end(); await gateway?.end(); });

test('register through the chat: cards, the real registration endpoint, then the follow-up sees it registered', { skip: skipReason }, async () => {
	const auth = { Authorization: `Bearer ${jwt.sign({ sub: FIX.studentA }, 'ai-register-test-secret')}`, 'Content-Type': 'application/json' };
	const chat = async (body: unknown) => {
		const res = await fetch(`${base}/ai/chat`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
		assert.equal(res.status, 200, await res.clone().text());
		return (await res.json() as any).payload.data;
	};
	try {
		script = [{ name: 'search_activities', args: { query: 'register through the chat' } }];
		const first = await chat({ message: 'Which talk can I register for?' });
		assert.deepEqual(first.activities.map((a: any) => a.activity_id), [FIX.registerMe]);
		assert.deepEqual(first.activity_ids, [FIX.registerMe]);
		assert.equal(first.proposal, null, 'nothing is registered or pre-ticked yet');
		const before = await owner.query(`SELECT count(*)::int AS n FROM "Registration" WHERE activity_id = $1 AND user_id = $2
			AND status IN ('pending_approval', 'confirmed', 'waitlisted')`, [FIX.registerMe, FIX.studentA]);
		assert.equal(before.rows[0].n, 0);

		// The student ticks it and confirms: the client calls the normal registration endpoint with their own session.
		const reg = await fetch(`${base}/activities/${FIX.registerMe}/registrations`, { method: 'POST', headers: auth, body: '{}' });
		assert.ok([200, 201].includes(reg.status), `registration status ${reg.status}: ${await reg.clone().text()}`);
		const after = await owner.query(`SELECT status FROM "Registration" WHERE activity_id = $1 AND user_id = $2
			AND status IN ('pending_approval', 'confirmed', 'waitlisted')`, [FIX.registerMe, FIX.studentA]);
		assert.equal(after.rows.length, 1);

		// The follow-up carries the results and the signed ids of the earlier reply; the server checks them again.
		script = [];
		const history = [{ role: 'user', text: 'Which talk can I register for?' },
			{ role: 'assistant', text: first.reply, signature: first.signature, activity_ids: first.activity_ids }];
		await chat({ message: 'I confirmed 1 registration.', history, action_result: { kind: 'registration', results: [
			{ activity_id: FIX.registerMe, title: 'AI test activity to register through the chat', outcome: after.rows[0].status === 'confirmed' ? 'confirmed' : 'pending_approval' }] } });
		assert.match(lastUserTurn, /Registration results reported by the app/);
		assert.match(lastUserTurn, new RegExp(`activity_id: ${FIX.registerMe}\\): already_registered`));

		// A forged id list is refused before anything runs.
		const forged = await fetch(`${base}/ai/chat`, { method: 'POST', headers: auth, body: JSON.stringify({ message: 'the first one',
			history: [{ role: 'assistant', text: first.reply, signature: first.signature, activity_ids: [FIX.facultyBOnly] }] }) });
		assert.equal(forged.status, 400);

		// After registering, the activity is no longer offered.
		script = [{ name: 'search_activities', args: { query: 'register through the chat' } }];
		const again = await chat({ message: 'Which talk can I register for?' });
		assert.deepEqual(again.activities ?? [], []);
	} finally {
		// Cancel rather than delete (other rows may point at the registration), so the next run can register again.
		await owner.query(`UPDATE "Registration" SET status = 'cancelled' WHERE activity_id = $1 AND user_id = $2
			AND status IN ('pending_approval', 'confirmed', 'waitlisted')`, [FIX.registerMe, FIX.studentA]);
	}
});

