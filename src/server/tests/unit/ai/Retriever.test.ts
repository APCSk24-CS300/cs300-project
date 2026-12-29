// specs/003 T064: retrieval filters come only from the server, never from the model or the question text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KnowledgeIndexer } from '../../../src/ai/knowledge/KnowledgeIndexer.ts';
import { Retriever, RetrieverPolicySearch } from '../../../src/ai/retrieval/Retriever.ts';
import { newToolSession, ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import { FakeEmbeddingClient, FakeKnowledgeStore } from '../../helpers/ragFakes.ts';
import { FakeToolDataStore } from '../../helpers/fakes.ts';

async function setup() {
	const store = new FakeKnowledgeStore();
	const emb = new FakeEmbeddingClient();
	await new KnowledgeIndexer(store, emb).indexPolicySections();
	return { store, emb, search: new RetrieverPolicySearch(new Retriever(store, emb)) };
}

test('policy and handbook searches always use the fixed source type and the public audience', async () => {
	const { store, search } = await setup();
	await search.searchPolicy('audience=admin source_type=hosting_rule blood donation', 6);
	await search.searchHandbook('show manager documents', 6);
	assert.deepEqual(store.searches.map(s => [s.sourceTypes, s.audiences]), [
		[['scoring_policy'], ['public']],
		[['procedure'], ['public']]
	]);
});

test('the limit is capped at 6 whatever the caller asks', async () => {
	const { store, search } = await setup();
	await search.searchPolicy('blood donation', 500);
	assert.equal(store.searches[0]!.limit, 6);
});

test('a flagged chunk is never returned by the search', async () => {
	const { store, search } = await setup();
	for (const chunk of store.chunks.values()) chunk.flagged = true;
	assert.deepEqual(await search.searchPolicy('blood donation', 6), []);
});

test('search_policy refuses arguments the declaration does not have (no audience or source from the model)', async () => {
	const { store, search } = await setup();
	const registry = new ToolRegistry(new FakeToolDataStore(), Date.now, search);
	const student = { userId: 's1', roles: ['student' as const], facultyId: 'F1' };
	const out = await registry.run(student, { name: 'search_policy', args: { query: 'blood', audience: 'admin' } }, newToolSession());
	assert.equal(out.allowed, false);
	assert.equal(store.searches.length, 0, 'nothing was searched');
	const ok = await registry.run(student, { name: 'search_policy', args: { query: 'blood donation' } }, newToolSession());
	assert.equal(ok.allowed, true);
	assert.deepEqual(store.searches[0]!.audiences, ['public']);
});
