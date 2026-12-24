// specs/003 T074: the four manager tools (US6): offered only to managers with ai.chat.manager_tools, own activities only,
// official documents only ("no information" when none was uploaded), suggestions labelled and limited to 3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { KnowledgeIndexer } from '../../../../../src/ai/knowledge/KnowledgeIndexer.ts';
import { uploadDocuments } from '../../../../../src/ai/knowledge/uploadDocuments.ts';
import { Retriever, RetrieverPolicySearch } from '../../../../../src/ai/retrieval/Retriever.ts';
import { newToolSession, SUGGESTION_NOTE, ToolRegistry } from '../../../../../src/ai/tools/ToolRegistry.ts';
import type { AIIdentity } from '../../../../../src/types/AIIdentity.ts';
import { FakeEmbeddingClient, FakeKnowledgeStore } from '../../../../helpers/ragFakes.ts';
import { FakeToolDataStore } from '../../../../helpers/fakes.ts';

const MANAGER_TOOLS = ['get_allowed_venues', 'get_hosting_rules', 'get_my_managed_activities', 'suggest_score_criterion'];
const manager: AIIdentity = { userId: 'm1', roles: ['manager'], facultyId: null, managerTools: true };
const managerWithout: AIIdentity = { userId: 'm2', roles: ['manager'], facultyId: null };
const student: AIIdentity = { userId: 's1', roles: ['student'], facultyId: 'F1' };

async function setup(upload = true) {
	const store = new FakeKnowledgeStore();
	const emb = new FakeEmbeddingClient();
	const indexer = new KnowledgeIndexer(store, emb);
	await indexer.indexPolicySections();
	if (upload) {
		await indexer.indexSource('hosting_rule', 'outdoor', uploadDocuments({ sourceType: 'hosting_rule', sourceId: 'outdoor', title: 'Outdoor events',
			contentMd: 'Rule 3.2: outdoor events over 100 people need a safety plan approved 14 days before.', audience: 'manager',
			facultyIds: null, validUntil: null, authorUserId: 'admin' }));
		await indexer.indexSource('venue_list', 'campus-1', uploadDocuments({ sourceType: 'venue_list', sourceId: 'campus-1', title: 'Venues',
			contentMd: 'Hall I: 300 seats.\n\nRoom E301: 60 seats.', audience: 'manager', facultyIds: ['IT'], validUntil: null, authorUserId: 'admin' }));
	}
	const data = new FakeToolDataStore();
	data.managed = { m1: [{ activity_id: 'ACT-M1', title: 'Blood donation day', status: 'published', confirmed: 40, pending: 3, waitlisted: 0 }],
		m3: [{ activity_id: 'ACT-M3', title: 'Other manager event', status: 'published', confirmed: 9, pending: 0, waitlisted: 0 }] };
	const registry = new ToolRegistry(data, Date.now, new RetrieverPolicySearch(new Retriever(store, emb)));
	return { store, data, registry };
}

test('offered only to managers holding ai.chat.manager_tools; never to students or administrators', async () => {
	const { registry } = await setup();
	const names = (who: AIIdentity) => registry.forIdentity(who).map(d => d.name).filter(n => MANAGER_TOOLS.includes(n)).sort();
	assert.deepEqual(names(manager), MANAGER_TOOLS);
	assert.deepEqual(names(managerWithout), []);
	assert.deepEqual(names(student), []);
	assert.deepEqual(names({ userId: 'a', roles: ['administrator'], facultyId: null, managerTools: true }), []);
	const refused = await registry.run(student, { name: 'get_hosting_rules', args: { query: 'outdoor' } }, newToolSession());
	assert.equal(refused.allowed, false);
});

test('get_my_managed_activities: own activities only, totals only, another manager\'s activity returns nothing', async () => {
	const { registry, data } = await setup();
	const own = await registry.run(manager, { name: 'get_my_managed_activities', args: {} }, newToolSession());
	assert.deepEqual((own.result as any).rows, [{ activity_id: 'ACT-M1', title: 'Blood donation day', status: 'published', confirmed: 40, pending: 3, waitlisted: 0 }]);
	const other = await registry.run(manager, { name: 'get_my_managed_activities', args: { activity_id: 'ACT-M3' } }, newToolSession());
	assert.equal((other.result as any).count, 0);
	assert.ok(data.managedQueries.every(q => q.managerUserId === 'm1'), 'the manager comes from the identity');
	const forged = await registry.run(manager, { name: 'get_my_managed_activities', args: { manager_user_id: 'm3' } }, newToolSession());
	assert.equal(forged.allowed, false);
	const bad = await registry.run(manager, { name: 'get_my_managed_activities', args: { activity_id: "x' OR 1=1 --" } }, newToolSession());
	assert.equal(bad.allowed, false);
});

test('hosting rules and venues come from uploaded documents, with sources; without a document the tool says so', async () => {
	const { registry, store } = await setup();
	const session = newToolSession();
	const rules = await registry.run(manager, { name: 'get_hosting_rules', args: { query: 'outdoor events over 100 people safety plan' } }, session);
	assert.ok(JSON.stringify(rules.result).includes('Rule 3.2'));
	assert.ok(session.sources.some(s => s.label.startsWith('Hosting rules')));
	assert.deepEqual(store.searches.at(-1)!.sourceTypes, ['hosting_rule']);
	assert.deepEqual(store.searches.at(-1)!.audiences, ['public', 'manager']);
	const venues = await registry.run(manager, { name: 'get_allowed_venues', args: { query: 'hall 300 seats' } }, newToolSession());
	assert.equal((venues.result as any).count, 0, 'a venue list limited to faculty IT is not found by a manager without that faculty');

	const empty = await setup(false);
	const none = await empty.registry.run(manager, { name: 'get_hosting_rules', args: { query: 'outdoor' } }, newToolSession());
	assert.deepEqual((none.result as any).rows, [{ no_document: true, message: 'No official hosting rules have been provided.' }]);
});

test('suggest_score_criterion: at most 3 sections from the policy, each labelled as a suggestion to be confirmed', async () => {
	const { registry } = await setup();
	const session = newToolSession();
	const out = await registry.run(manager, { name: 'suggest_score_criterion', args: { event: 'blood donation day' } }, session);
	const rows = (out.result as any).rows as { section_key: string, suggestion: string }[];
	assert.ok(rows.length >= 1 && rows.length <= 3);
	assert.equal(rows[0]!.section_key, '4.1');
	assert.ok(rows.every(r => r.suggestion === SUGGESTION_NOTE));
	assert.ok(session.sources.some(s => s.kind === 'policy'));
	const empty = await registry.run(manager, { name: 'suggest_score_criterion', args: {} }, newToolSession());
	assert.equal(empty.allowed, false);
});

test('uploaded documents are deterministic: an unchanged upload embeds nothing again', async () => {
	const store = new FakeKnowledgeStore();
	const emb = new FakeEmbeddingClient();
	const indexer = new KnowledgeIndexer(store, emb);
	const docs = () => uploadDocuments({ sourceType: 'faq', sourceId: 'faq-1', title: 'FAQ', contentMd: 'Q: a?\n\nA: b.', audience: 'public',
		facultyIds: null, validUntil: null, authorUserId: 'admin' });
	assert.equal((await indexer.indexSource('faq', 'faq-1', docs())).embedded, 1);
	assert.equal((await indexer.indexSource('faq', 'faq-1', docs())).embedded, 0);
	assert.equal(docs()[0]!.contentHash, createHash('sha256').update('FAQ\nQ: a?\nA: b.').digest('hex'));
});
