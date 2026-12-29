import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'training-sections-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld } = await import('../helpers/managerWorld.ts');
const { FakeAdminAccessStore } = await import('../helpers/adminFakes.ts');
const { FakeRequestLogStore, FakeSettingsSource } = await import('../helpers/fakes.ts');
const { FakeEmbeddingClient, FakeKnowledgeStore } = await import('../helpers/ragFakes.ts');
const { KnowledgeIndexer } = await import('../../src/ai/knowledge/KnowledgeIndexer.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let server: Server, base: string;
let settings: InstanceType<typeof FakeSettingsSource>;
let logs: InstanceType<typeof FakeRequestLogStore>;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'training-sections-test-secret')}` });

async function call(method: string, path: string, sub: string | null, body?: unknown) {
	const res = await fetch(base + path, {
		method, headers: { ...(sub ? auth(sub) : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const json = await res.json() as any;
	if (res.status !== 405) assertMatchesContract(method, path, res.status, json);
	return { status: res.status, body: json, retryAfter: res.headers.get('retry-after') };
}

const SECTIONS = [
	{ policyKey: 'hcmus-1028-2020-v1', sectionKey: '1.3.4', category: 1, title: 'Research meetings, seminars and specialist sessions', summary: 'Seminars.' },
	{ policyKey: 'hcmus-1028-2020-v1', sectionKey: '4.1', category: 4, title: 'Voluntary blood donation', summary: 'Blood.' }
];

before(() => { console.error = () => {}; });

beforeEach(async () => {
	const world = ManagerWorld.default();
	const access = world.accessStore() as InstanceType<typeof FakeAdminAccessStore>;
	access.accounts.M1 = { roles: ['manager'], permissions: ['activity.manage', 'ai.chat.manager_tools'] };
	const knowledge = new FakeKnowledgeStore();
	const embeddings = new FakeEmbeddingClient();
	await new KnowledgeIndexer(knowledge, embeddings).indexPolicySections();
	settings = new FakeSettingsSource();
	logs = new FakeRequestLogStore();
	const app = createApp({
		llmClient: { async generate() { return { text: '{"suggestions":[{"section_key":"1.3.4","reason":"A research seminar."}]}', blocked: false }; } },
		embeddingClient: embeddings, knowledgeStore: knowledge, settingsSource: settings, requestLogStore: logs,
		trainingSectionStore: { async listCurrent() { return { policyKey: 'hcmus-1028-2020-v1', items: SECTIONS }; },
			async titleOf(_p: string, s: string) { return SECTIONS.find(x => x.sectionKey === s)?.title ?? null; } },
		adminAccessStore: access, managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, quiet: true
	});
	server?.close();
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => { console.error = realError; server.close(); });

const SEMINAR = { title: 'Journal club', description: 'A research seminar where students read a scientific paper.' };

test('GET the section list as a manager; 401 without a token; 403 for a student; 405 for POST', async () => {
	const ok = await call('GET', '/manager/training-sections', 'M2');
	assert.equal(ok.status, 200);
	assert.equal(ok.body.data.items.length, 2);
	assert.equal((await call('GET', '/manager/training-sections', null)).status, 401);
	assert.equal((await call('GET', '/manager/training-sections', 'S1')).status, 403);
	assert.equal((await call('POST', '/manager/training-sections', 'M1', {})).status, 405);
});

test('POST suggestions: top sections with reason, distance and confidence, one log row', async () => {
	const r = await call('POST', '/manager/training-sections/suggestions', 'M1', SEMINAR);
	assert.equal(r.status, 200);
	assert.equal(r.body.data.status, 'ok');
	assert.equal(r.body.data.grounded, true);
	assert.equal(r.body.data.suggestions[0].sectionKey, '1.3.4');
	assert.equal(r.body.data.suggestions[0].reason, 'A research seminar.');
	assert.ok(r.body.data.suggestions.length <= 3);
	assert.equal(logs.rows.length, 1);
	assert.equal(logs.rows[0]!.topic, 'score_mapping');
});

test('POST suggestions needs both permissions and a valid body', async () => {
	assert.equal((await call('POST', '/manager/training-sections/suggestions', 'M2', SEMINAR)).body.code, 'FORBIDDEN');
	assert.equal((await call('POST', '/manager/training-sections/suggestions', 'S1', SEMINAR)).status, 403);
	assert.equal((await call('POST', '/manager/training-sections/suggestions', 'ADMIN', SEMINAR)).status, 403, 'US1 scenario 5: an administrator too');
	assert.equal(logs.rows.length, 0, 'refused requests never reach the AI');
	const bad = await call('POST', '/manager/training-sections/suggestions', 'M1', { description: 'short' });
	assert.equal(bad.status, 400);
	assert.equal(bad.body.errors[0].field, 'description');
});

test('kill switch gives 503 AI_UNAVAILABLE without calling the AI', async () => {
	settings.values['ai.enabled'] = 'false';
	const off = await call('POST', '/manager/training-sections/suggestions', 'M1', SEMINAR);
	assert.equal(off.status, 503);
	assert.equal(off.body.code, 'AI_UNAVAILABLE');
	assert.equal(logs.rows[0]!.outcome, 'disabled');
});

test('the sixth request in a minute gives 429 RATE_LIMITED with Retry-After', async () => {
	for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/manager/training-sections/suggestions', 'M1', SEMINAR)).status, 200);
	const limited = await call('POST', '/manager/training-sections/suggestions', 'M1', SEMINAR);
	assert.equal(limited.status, 429);
	assert.equal(limited.body.code, 'RATE_LIMITED');
	assert.ok(Number(limited.retryAfter) > 0);
	assert.equal(limited.body.retryAfterSeconds, Number(limited.retryAfter));
});

test('an activity saves the chosen section as proposed; an unknown section is a field error', async () => {
	const created = await call('POST', '/manager/activities', 'M1', { title: 'Journal club', organizationId: '1',
		trainingSection: { policyKey: 'hcmus-1028-2020-v1', sectionKey: '1.3.4', reason: 'A research seminar.' } });
	assert.equal(created.status, 201);
	assert.deepEqual(created.body.data.trainingSection, { policyKey: 'hcmus-1028-2020-v1', sectionKey: '1.3.4', reason: 'A research seminar.',
		title: 'Research meetings, seminars and specialist sessions', classification: 'proposed' });
	const unknown = await call('POST', '/manager/activities', 'M1', { title: 'X', organizationId: '1',
		trainingSection: { policyKey: 'hcmus-1028-2020-v1', sectionKey: '6.9', reason: 'r' } });
	assert.equal(unknown.status, 400);
	assert.equal(unknown.body.errors[0].field, 'trainingSection.sectionKey');
});
