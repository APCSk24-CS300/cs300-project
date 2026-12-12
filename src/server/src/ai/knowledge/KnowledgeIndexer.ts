import type { EmbeddingClient } from '../../clients/EmbeddingClient.ts';
import type { KnowledgeStore } from '../../repositories/AiKnowledgeRepository.ts';
import { sectionDocument } from './policyDocuments.ts';

export interface IndexReport {
	sections: number,     // sections in the policy view
	embedded: number,     // chunks embedded and written in this run
	unchanged: number,    // chunks whose stored hash already matched
	deactivated: number,  // chunks of sections that no longer exist
	tokens: number        // estimated embedding tokens spent
}

/**
 * Builds the policy part of the knowledge index (specs/010 FR-008): one chunk per training policy section. Only chunks whose
 * content hash changed are embedded, all in one batch request, so restarting the server costs no Gemini quota (research R2).
 * Runs as the ai_gateway role through the store. Safe to run again at any time.
 */
export class KnowledgeIndexer {
	private readonly store: KnowledgeStore;
	private readonly embeddings: EmbeddingClient;

	constructor(store: KnowledgeStore, embeddings: EmbeddingClient) {
		this.store = store;
		this.embeddings = embeddings;
	}

	async indexPolicySections(): Promise<IndexReport> {
		const docs = (await this.store.policySections()).map(sectionDocument);
		const stored = new Map((await this.store.chunkHashes('scoring_policy')).map(h => [`${h.sourceId}#${h.chunkIndex}`, h]));
		const changed = docs.filter(d => {
			const s = stored.get(`${d.sourceId}#${d.chunkIndex}`);
			return !s || !s.isActive || s.contentHash !== d.contentHash;
		});
		let tokens = 0;
		if (changed.length > 0) {
			const out = await this.embeddings.embedDocuments(changed.map(d => d.content));
			tokens = out.tokens;
			await this.store.upsertChunks(changed.map((d, i) => ({ ...d, embedding: out.vectors[i]! })));
		}
		// An empty policy view (for example a missing grant) must not wipe a working index.
		const deactivated = docs.length > 0 ? await this.store.deactivateOthers('scoring_policy', docs.map(d => d.sourceId)) : 0;
		return { sections: docs.length, embedded: changed.length, unchanged: docs.length - changed.length, deactivated, tokens };
	}
}
