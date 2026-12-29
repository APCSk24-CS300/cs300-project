import { createHash } from 'node:crypto';
import type { EmbeddingClient } from '../../clients/EmbeddingClient.ts';
import type { ChunkHit, KnowledgeStore } from '../../repositories/AiKnowledgeRepository.ts';
import { escapeTags } from '../prompt/escapeTags.ts';

/** Design 4.3: a chunk counts as relevant when its cosine distance is at most 0.35. */
export const MATCH_THRESHOLD = 0.35;
/** Design 4.3: the prompt holds at most 6 retrieved chunks. */
export const MAX_CHUNKS = 6;
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX = 200;

export interface RetrievalQuery {
	text: string,
	sourceTypes: string[],
	audiences: string[],     // from the verified role
	limit?: number,          // at most MAX_CHUNKS
	facultyId?: string | null, // from the verified identity
	threshold?: number       // drop hits farther than this; undefined keeps every hit (the caller labels them)
}

export interface RetrievalResult {
	hits: ChunkHit[],
	embeddingTokens: number,   // 0 when the query embedding came from the cache
	cached: boolean
}

/**
 * Query side of the RAG pipeline: embeds the text (cached for 10 minutes by SHA-256, so a repeated click costs no quota) and
 * runs one filtered vector search. Throws the embedding client's LLMError unchanged so callers can map quota to 429.
 */
export class Retriever {
	private readonly store: KnowledgeStore;
	private readonly embeddings: EmbeddingClient;
	private readonly now: () => number;
	private readonly cache = new Map<string, { vector: number[], at: number }>();

	constructor(store: KnowledgeStore, embeddings: EmbeddingClient, now: () => number = Date.now) {
		this.store = store;
		this.embeddings = embeddings;
		this.now = now;
	}

	/** Number of active chunks of a type, to tell "nothing matched" from "nothing indexed yet". */
	indexedCount(sourceType: string): Promise<number> {
		return this.store.countActive(sourceType);
	}

	async search(q: RetrievalQuery): Promise<RetrievalResult> {
		const key = createHash('sha256').update(q.text).digest('hex');
		const t = this.now();
		let entry = this.cache.get(key);
		let tokens = 0;
		const cached = Boolean(entry && t - entry.at < CACHE_TTL_MS);
		if (!cached) {
			const out = await this.embeddings.embedQuery(q.text);
			tokens = out.tokens;
			entry = { vector: out.vectors[0]!, at: t };
			this.remember(key, entry);
		}
		const limit = Math.min(Math.max(1, q.limit ?? MAX_CHUNKS), MAX_CHUNKS);
		const hits = await this.store.search({ embedding: entry!.vector, sourceTypes: q.sourceTypes, audiences: q.audiences, limit,
			facultyId: q.facultyId ?? null });
		const kept = q.threshold === undefined ? hits : hits.filter(h => h.distance <= q.threshold!);
		return { hits: kept, embeddingTokens: tokens, cached };
	}

	private remember(key: string, entry: { vector: number[], at: number }) {
		this.cache.delete(key);
		this.cache.set(key, entry);
		while (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
	}
}

/** One policy passage as the chat model sees it (search_policy tool, specs/010 FR-010). */
export interface PolicyPassage {
	policy_key: string,
	section_key: string,
	trust: 'official' | 'staff_written',
	distance: number,
	content: string
}

/** One piece of the student handbook as the chat model sees it (search_handbook tool). */
export interface HandbookPassage {
	source: string,          // edition and piece, e.g. stsv-2025:042
	trust: 'official' | 'staff_written',
	distance: number,
	content: string          // starts with where it comes from: part, chapter, article and printed pages
}

/** Knowledge search for the chat: chunks within the 0.35 threshold, closest first. */
/** One piece of an uploaded document (hosting rules, venue list, FAQ) as the chat model sees it (manager tools, US6). */
export interface KnowledgePassage {
	source: string,          // source type, source id and piece, e.g. hosting_rule:outdoor-2026#0
	trust: 'official' | 'staff_written',
	distance: number,
	content: string
}

export type ManagerSourceType = 'hosting_rule' | 'venue_list';

export interface PolicySearch {
	searchPolicy(query: string, limit: number): Promise<PolicyPassage[]>,
	/** Manager documents (US6). `indexed` is false when no document of the type was ever uploaded. */
	searchManagerDocs?(sourceType: ManagerSourceType, query: string, limit: number, facultyId: string | null): Promise<{ indexed: boolean, passages: KnowledgePassage[] }>,
	/** Optional so older fakes still work; the search_handbook tool is offered only when it exists. */
	searchHandbook?(query: string, limit: number): Promise<HandbookPassage[]>
}

/** PolicySearch over the Retriever. Content is escaped so a passage cannot pose as a prompt tag (design 5.1). */
export class RetrieverPolicySearch implements PolicySearch {
	private readonly retriever: Retriever;

	constructor(retriever: Retriever) {
		this.retriever = retriever;
	}

	async searchPolicy(query: string, limit: number): Promise<PolicyPassage[]> {
		const out = await this.retriever.search({ text: query, sourceTypes: ['scoring_policy'], audiences: ['public'], limit, threshold: MATCH_THRESHOLD });
		return out.hits.map(h => {
			const i = h.sourceId.lastIndexOf(':');
			return { policy_key: h.sourceId.slice(0, i), section_key: h.sourceId.slice(i + 1), trust: h.trust,
				distance: Math.round(h.distance * 1000) / 1000, content: escapeTags(h.content) };
		});
	}

	async searchManagerDocs(sourceType: ManagerSourceType, query: string, limit: number, facultyId: string | null) {
		if (await this.retriever.indexedCount(sourceType) === 0) return { indexed: false, passages: [] };
		const out = await this.retriever.search({ text: query, sourceTypes: [sourceType], audiences: ['public', 'manager'], limit, facultyId,
			threshold: MATCH_THRESHOLD });
		return { indexed: true, passages: out.hits.map(h => ({ source: `${h.sourceType}:${h.sourceId}#${h.chunkIndex}`, trust: h.trust,
			distance: Math.round(h.distance * 1000) / 1000, content: escapeTags(h.content) })) };
	}

	async searchHandbook(query: string, limit: number): Promise<HandbookPassage[]> {
		const out = await this.retriever.search({ text: query, sourceTypes: ['procedure'], audiences: ['public'], limit, threshold: MATCH_THRESHOLD });
		return out.hits.map(h => ({ source: `${h.sourceId}#${h.chunkIndex}`, trust: h.trust,
			distance: Math.round(h.distance * 1000) / 1000, content: escapeTags(h.content) }));
	}
}
