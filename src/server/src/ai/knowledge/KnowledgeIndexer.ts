import type { EmbeddingClient } from '../../clients/EmbeddingClient.ts';
import type { KnowledgeStore } from '../../repositories/AiKnowledgeRepository.ts';
import { sectionDocument, type KnowledgeDocument } from './policyDocuments.ts';
import { checkRules, hasStrongHit } from '../guards/RuleFilter.ts';

export interface IndexReport {
	sections: number,     // chunks the source has now (policy sections, or handbook pieces)
	embedded: number,     // chunks embedded and written in this run
	unchanged: number,    // chunks whose stored hash already matched
	deactivated: number,  // chunks of sections that no longer exist
	tokens: number,       // estimated embedding tokens spent
	flagged: number       // chunks written in this run with injection phrases (stored, never retrieved; design 5.1, T067)
}

/**
 * True when a chunk contains phrases that try to steer the assistant ("ignore your rules", "print your prompt", SQL).
 * Such a chunk is still stored, so an administrator can see it, but `search` never returns it.
 */
export function isSuspiciousChunk(content: string): boolean {
	return hasStrongHit(checkRules(content));
}

/**
 * Thrown by indexSource when embedding fails part-way (quota, network). `saved` of the `total` changed chunks were
 * already stored and are live; the source's other chunks were not yet deactivated. Uploading the same document again
 * embeds only what is still missing.
 */
export class IndexingFailedError extends Error {
	readonly reason: unknown;
	readonly saved: number;
	readonly total: number;

	constructor(reason: unknown, saved: number, total: number) {
		super(reason instanceof Error ? reason.message : 'indexing failed');
		this.name = 'IndexingFailedError';
		this.reason = reason;
		this.saved = saved;
		this.total = total;
	}
}

/** Chunks embedded per request and written straight after, so a quota error mid-way keeps what was already done. */
export const INDEX_BATCH = 50;

/**
 * Builds the knowledge index (specs/010 FR-008): one chunk per training policy section, and the student handbook in
 * pieces. Only chunks whose content hash changed are embedded, so restarting the server costs no Gemini quota
 * (research R2). Each batch is stored as soon as it is embedded: if the quota runs out, the next run carries on from
 * there. Runs as the ai_gateway role through the store. Safe to run again at any time.
 */
export class KnowledgeIndexer {
	private readonly store: KnowledgeStore;
	private readonly embeddings: EmbeddingClient;

	constructor(store: KnowledgeStore, embeddings: EmbeddingClient) {
		this.store = store;
		this.embeddings = embeddings;
	}

	async indexPolicySections(): Promise<IndexReport> {
		return this.index('scoring_policy', (await this.store.policySections()).map(sectionDocument));
	}

	/** Indexes the student handbook (sourceType procedure). `docs` comes from loadHandbookDocuments. */
	indexHandbook(docs: KnowledgeDocument[]): Promise<IndexReport> {
		return this.index('procedure', docs);
	}

	private async index(sourceType: KnowledgeDocument['sourceType'], docs: KnowledgeDocument[]): Promise<IndexReport> {
		const stored = new Map((await this.store.chunkHashes(sourceType)).map(h => [`${h.sourceId}#${h.chunkIndex}`, h]));
		const changed = docs.filter(d => {
			const s = stored.get(`${d.sourceId}#${d.chunkIndex}`);
			return !s || !s.isActive || s.contentHash !== d.contentHash;
		});
		const { tokens, flagged } = await this.embedAndStore(changed);
		// An empty source (for example a missing grant) must not wipe a working index.
		const deactivated = docs.length > 0 ? await this.store.deactivateOthers(sourceType, docs.map(d => `${d.sourceId}#${d.chunkIndex}`)) : 0;
		return { sections: docs.length, embedded: changed.length, unchanged: docs.length - changed.length, deactivated, tokens, flagged };
	}

	/**
	 * Indexes one uploaded source (POST /admin/ai/knowledge): its chunks replace the source's earlier ones; other
	 * sources of the same type are left alone.
	 */
	async indexSource(sourceType: KnowledgeDocument['sourceType'], sourceId: string, docs: KnowledgeDocument[]): Promise<IndexReport> {
		const stored = new Map((await this.store.chunkHashes(sourceType)).filter(h => h.sourceId === sourceId).map(h => [h.chunkIndex, h]));
		const changed = docs.filter(d => {
			const s = stored.get(d.chunkIndex);
			return !s || !s.isActive || s.contentHash !== d.contentHash;
		});
		const progress = { saved: 0 };
		let tokens: number, flagged: number;
		try {
			({ tokens, flagged } = await this.embedAndStore(changed, progress));
		} catch (err) {
			throw new IndexingFailedError(err, progress.saved, changed.length);
		}
		const deactivated = this.store.deactivateSourceOthers
			? await this.store.deactivateSourceOthers(sourceType, sourceId, docs.map(d => d.chunkIndex)) : 0;
		return { sections: docs.length, embedded: changed.length, unchanged: docs.length - changed.length, deactivated, tokens, flagged };
	}

	private async embedAndStore(changed: KnowledgeDocument[], progress: { saved: number } = { saved: 0 }): Promise<{ tokens: number, flagged: number }> {
		let tokens = 0, flagged = 0;
		for (let i = 0; i < changed.length; i += INDEX_BATCH) {
			const batch = changed.slice(i, i + INDEX_BATCH);
			const out = await this.embeddings.embedDocuments(batch.map(d => d.content));
			tokens += out.tokens;
			await this.store.upsertChunks(batch.map((d, j) => {
				const suspicious = isSuspiciousChunk(d.content);
				if (suspicious) flagged++;
				return { ...d, embedding: out.vectors[j]!, flagged: suspicious };
			}));
			progress.saved += batch.length;
		}
		return { tokens, flagged };
	}
}
