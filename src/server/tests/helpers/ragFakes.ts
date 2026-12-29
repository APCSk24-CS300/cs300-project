// In-memory stand-ins for the RAG parts of the AI module (spec 010): no Gemini, no PostgreSQL.
import type { EmbeddingClient, EmbeddingResult } from '../../src/clients/EmbeddingClient.ts';
import type { ChunkHit, ChunkSearch, KnowledgeSourceSummary, KnowledgeStore, StoredChunkHash } from '../../src/repositories/AiKnowledgeRepository.ts';
import type { KnowledgeDocument, PolicySectionRow } from '../../src/ai/knowledge/policyDocuments.ts';

/** Three axes: academic, community, sport. A text's vector counts its keywords, so similar texts are close in cosine distance. */
const AXES: RegExp[] = [/seminar|research|paper|hội thảo|khoa học|bài báo/gi, /blood|volunteer|hiến máu|tình nguyện/gi, /football|sport|bóng đá|thể thao/gi];

export function vectorOf(text: string): number[] {
	const v = AXES.map(re => (text.match(re) ?? []).length);
	return v.every(n => n === 0) ? [0.1, 0.1, 0.1] : v;
}

export function cosineDistance(a: number[], b: number[]): number {
	const dot = a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);
	const na = Math.hypot(...a), nb = Math.hypot(...b);
	return na === 0 || nb === 0 ? 1 : 1 - dot / (na * nb);
}

export class FakeEmbeddingClient implements EmbeddingClient {
	readonly dimensions = 3;
	queries: string[] = [];
	batches: string[][] = [];
	fail: Error | null = null;
	/** Throws `fail` only once this many document batches have succeeded (a quota running out part-way). */
	failAfterBatches: number | null = null;

	async embedQuery(text: string): Promise<EmbeddingResult> {
		if (this.fail) throw this.fail;
		this.queries.push(text);
		return { vectors: [vectorOf(text)], tokens: 7 };
	}
	async embedDocuments(texts: string[]): Promise<EmbeddingResult> {
		if (this.fail && (this.failAfterBatches === null || this.batches.length >= this.failAfterBatches)) throw this.fail;
		this.batches.push(texts);
		return { vectors: texts.map(vectorOf), tokens: texts.length * 10 };
	}
}

export const POLICY = 'hcmus-1028-2020-v1';

export function sectionRow(key: string, title: string, summary: string, keywords = ''): PolicySectionRow {
	return { policy_key: POLICY, section_key: key, category: Number(key[0]), title, summary, keywords,
		rules: [{ rule_key: `${key}.r`, description: `${title} rule`, points: 5, unit: 'occurrence' }] };
}

export const SECTIONS: PolicySectionRow[] = [
	sectionRow('1.3.4', 'Research meetings, seminars and specialist sessions', 'Attending a research seminar.', 'hội thảo khoa học'),
	sectionRow('4.1', 'Voluntary blood donation', 'Donating blood voluntarily.', 'hiến máu'),
	sectionRow('3.1', 'University-level and higher competitions (non-academic)', 'Football and sport competitions.', 'bóng đá'),
	sectionRow('4.2', 'Volunteer activities during the semester', 'Volunteer activities.', 'tình nguyện')
];

/** KnowledgeStore in memory; `search` ranks by real cosine distance over the stored vectors. */
export class FakeKnowledgeStore implements KnowledgeStore {
	sections: PolicySectionRow[] = [...SECTIONS];
	chunks = new Map<string, KnowledgeDocument & { embedding: number[], isActive: boolean, flagged?: boolean }>();
	searches: ChunkSearch[] = [];
	fail = false;

	async policySections() { if (this.fail) throw new Error('db down'); return this.sections; }
	async chunkHashes(sourceType: string): Promise<StoredChunkHash[]> {
		return [...this.chunks.values()].filter(c => c.sourceType === sourceType)
			.map(c => ({ sourceId: c.sourceId, chunkIndex: c.chunkIndex, contentHash: c.contentHash, isActive: c.isActive }));
	}
	async upsertChunks(chunks: (KnowledgeDocument & { embedding: number[], flagged?: boolean })[]) {
		for (const c of chunks) this.chunks.set(`${c.sourceType}|${c.sourceId}|${c.chunkIndex}`, { ...c, isActive: true });
	}
	async deactivateSourceOthers(sourceType: string, sourceId: string, keep: number[]) {
		let n = 0;
		for (const c of this.chunks.values()) if (c.sourceType === sourceType && c.sourceId === sourceId && c.isActive && !keep.includes(c.chunkIndex)) { c.isActive = false; n++; }
		return n;
	}
	async deactivateOthers(sourceType: string, keep: string[]) {
		let n = 0;
		for (const c of this.chunks.values()) if (c.sourceType === sourceType && c.isActive && !keep.includes(`${c.sourceId}#${c.chunkIndex}`)) { c.isActive = false; n++; }
		return n;
	}
	async listSources(sourceTypes: string[], flaggedOnly: boolean) {
		const groups = new Map<string, KnowledgeSourceSummary>();
		for (const c of this.chunks.values()) {
			if (!c.isActive || !sourceTypes.includes(c.sourceType)) continue;
			const key = `${c.sourceType}|${c.sourceId}`;
			const g = groups.get(key) ?? { sourceType: c.sourceType, sourceId: c.sourceId, title: c.content.split('\n')[0]!, audience: c.audience,
				chunks: 0, flaggedChunks: 0, facultyIds: c.facultyIds ?? null, validUntil: c.validUntil?.toISOString() ?? null, updatedAt: new Date(0).toISOString() };
			g.chunks++; if (c.flagged) g.flaggedChunks++;
			groups.set(key, g);
		}
		return [...groups.values()].filter(g => !flaggedOnly || g.flaggedChunks > 0);
	}
	async deactivateSource(sourceType: string, sourceId: string) {
		let n = 0;
		for (const c of this.chunks.values()) if (c.sourceType === sourceType && c.sourceId === sourceId && c.isActive) { c.isActive = false; n++; }
		return n;
	}
	async countActive(sourceType: string) { return [...this.chunks.values()].filter(c => c.sourceType === sourceType && c.isActive).length; }
	async search(q: ChunkSearch): Promise<ChunkHit[]> {
		if (this.fail) throw new Error('db down');
		this.searches.push(q);
		return [...this.chunks.values()]
			.filter(c => c.isActive && !c.flagged && q.sourceTypes.includes(c.sourceType) && q.audiences.includes(c.audience)
				&& (!c.facultyIds || (q.facultyId != null && c.facultyIds.includes(q.facultyId))))
			.map(c => ({ sourceType: c.sourceType, sourceId: c.sourceId, chunkIndex: c.chunkIndex, content: c.content, trust: c.trust, distance: cosineDistance(q.embedding, c.embedding) }))
			.sort((a, b) => a.distance - b.distance)
			.slice(0, q.limit);
	}
}
