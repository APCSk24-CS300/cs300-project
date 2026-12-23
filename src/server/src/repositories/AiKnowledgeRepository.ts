import type { Pool } from 'pg';
import pgvector from 'pgvector';
import type { KnowledgeDocument, PolicySectionRow } from '../ai/knowledge/policyDocuments.ts';

/** What is stored for one chunk, enough to decide whether it must be embedded again. */
export interface StoredChunkHash {
	sourceId: string,
	chunkIndex: number,
	contentHash: string,
	isActive: boolean
}

/** One retrieved chunk. `distance` is the cosine distance (0 identical, 2 opposite). */
export interface ChunkHit {
	sourceType: string,
	sourceId: string,
	chunkIndex: number,
	content: string,
	trust: 'official' | 'staff_written',
	distance: number
}

export interface ChunkSearch {
	embedding: number[],
	sourceTypes: string[],
	audiences: string[],      // from the verified role, never from the model (design 6.3)
	limit: number,
	facultyId?: string | null // documents limited to faculties are found only by users of those faculties
}

/** One uploaded knowledge source as administrators see it. */
export interface KnowledgeSourceSummary {
	sourceType: string,
	sourceId: string,
	title: string,
	audience: string,
	chunks: number,
	flaggedChunks: number,
	facultyIds: string[] | null,
	validUntil: string | null,
	updatedAt: string
}

/** The knowledge index behind retrieval (specs/010). PostgreSQL in production, a fake in tests. */
export interface KnowledgeStore {
	policySections(): Promise<PolicySectionRow[]>,
	chunkHashes(sourceType: string): Promise<StoredChunkHash[]>,
	upsertChunks(chunks: (KnowledgeDocument & { embedding: number[], flagged?: boolean })[]): Promise<void>,
	/** Deactivates one source's active chunks not listed in `keep` (chunk indexes); returns how many. Uploads only. */
	deactivateSourceOthers?(sourceType: string, sourceId: string, keep: number[]): Promise<number>,
	/** Marks every active chunk of the type whose source is not in `keep` inactive; returns how many. */
	/** Deactivates the source's active chunks not listed in `keep`, as `<source_id>#<chunk_index>` keys. */
	deactivateOthers(sourceType: string, keep: string[]): Promise<number>,
	countActive(sourceType: string): Promise<number>,
	/** Uploaded sources with their chunk counts (admin knowledge list, T076). */
	listSources?(sourceTypes: string[], flaggedOnly: boolean): Promise<KnowledgeSourceSummary[]>,
	/** Sets every chunk of one source inactive; returns how many changed. */
	deactivateSource?(sourceType: string, sourceId: string): Promise<number>,
	search(query: ChunkSearch): Promise<ChunkHit[]>
}

/** pgvector's own serializer (the `pgvector` package) for a `$n::vector` parameter. */
export const toVectorLiteral = (v: number[]): string => pgvector.toSql(v) as string;

/**
 * KnowledgeStore as the ai_gateway role: reads ai_training_section_v, writes only AiKnowledgeChunk (migration 012).
 * Every query is fixed and parameterized.
 */
export class AiKnowledgeRepository implements KnowledgeStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async policySections(): Promise<PolicySectionRow[]> {
		const { rows } = await this.pool.query<PolicySectionRow>(
			`SELECT policy_key, section_key, category::int AS category, title, summary, keywords, rules,
			        to_jsonb(v)->>'category_title' AS category_title   -- migration 041; NULL on older views
			 FROM ai_training_section_v v
			 ORDER BY policy_key, string_to_array(section_key, '.')::int[]`);
		return rows;
	}

	async chunkHashes(sourceType: string): Promise<StoredChunkHash[]> {
		const { rows } = await this.pool.query<{ source_id: string, chunk_index: number, content_hash: string, is_active: boolean }>(
			'SELECT source_id, chunk_index, content_hash, is_active FROM "AiKnowledgeChunk" WHERE source_type = $1', [sourceType]);
		return rows.map(r => ({ sourceId: r.source_id, chunkIndex: r.chunk_index, contentHash: r.content_hash, isActive: r.is_active }));
	}

	async upsertChunks(chunks: (KnowledgeDocument & { embedding: number[], flagged?: boolean })[]): Promise<void> {
		if (chunks.length === 0) return;
		const client = await this.pool.connect();
		try {
			await client.query('BEGIN');
			for (const c of chunks) {
				await client.query(
					`INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust,
					                                 flagged, faculty_ids, valid_until, author_user_id)
					 VALUES ($1, $2, $3, $4, $5, $6::vector, $7, $8, $9, $10, $11, $12)
					 ON CONFLICT (source_type, source_id, chunk_index) DO UPDATE
					 SET content = EXCLUDED.content, content_hash = EXCLUDED.content_hash, embedding = EXCLUDED.embedding,
					     audience = EXCLUDED.audience, trust = EXCLUDED.trust, flagged = EXCLUDED.flagged,
					     faculty_ids = EXCLUDED.faculty_ids, valid_until = EXCLUDED.valid_until, author_user_id = EXCLUDED.author_user_id,
					     is_active = TRUE, updated_at = CURRENT_TIMESTAMP`,
					[c.sourceType, c.sourceId, c.chunkIndex, c.content, c.contentHash, toVectorLiteral(c.embedding), c.audience, c.trust,
					 c.flagged ?? false, c.facultyIds ?? null, c.validUntil ?? null, c.authorUserId ?? null]);
			}
			await client.query('COMMIT');
		} catch (err) {
			await client.query('ROLLBACK').catch(() => {});
			throw err;
		} finally {
			client.release();
		}
	}

	async deactivateOthers(sourceType: string, keep: string[]): Promise<number> {
		const res = await this.pool.query(
			`UPDATE "AiKnowledgeChunk" SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
			 WHERE source_type = $1 AND is_active AND NOT ((source_id || '#' || chunk_index) = ANY ($2::text[]))`, [sourceType, keep]);
		return res.rowCount ?? 0;
	}

	async deactivateSourceOthers(sourceType: string, sourceId: string, keep: number[]): Promise<number> {
		const res = await this.pool.query(
			`UPDATE "AiKnowledgeChunk" SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
			 WHERE source_type = $1 AND source_id = $2 AND is_active AND NOT (chunk_index = ANY ($3::int[]))`, [sourceType, sourceId, keep]);
		return res.rowCount ?? 0;
	}

	async listSources(sourceTypes: string[], flaggedOnly: boolean): Promise<KnowledgeSourceSummary[]> {
		const { rows } = await this.pool.query<{ source_type: string, source_id: string, audience: string, chunks: string, flagged: string,
			faculty_ids: string[] | null, valid_until: Date | null, updated_at: Date, title: string }>(
			`SELECT source_type, source_id, min(audience) AS audience, count(*) AS chunks, count(*) FILTER (WHERE flagged) AS flagged,
			        (array_agg(faculty_ids ORDER BY chunk_index))[1] AS faculty_ids, max(valid_until) AS valid_until, max(updated_at) AS updated_at,
			        left(split_part((array_agg(content ORDER BY chunk_index))[1], E'\n', 1), 200) AS title
			 FROM "AiKnowledgeChunk"
			 WHERE is_active AND source_type = ANY ($1::text[])
			 GROUP BY source_type, source_id
			 HAVING NOT $2::boolean OR count(*) FILTER (WHERE flagged) > 0
			 ORDER BY max(updated_at) DESC, source_type, source_id
			 LIMIT 500`, [sourceTypes, flaggedOnly]);
		return rows.map(r => ({ sourceType: r.source_type, sourceId: r.source_id, title: r.title, audience: r.audience,
			chunks: Number(r.chunks), flaggedChunks: Number(r.flagged), facultyIds: r.faculty_ids,
			validUntil: r.valid_until?.toISOString() ?? null, updatedAt: r.updated_at.toISOString() }));
	}

	async deactivateSource(sourceType: string, sourceId: string): Promise<number> {
		const result = await this.pool.query(
			`UPDATE "AiKnowledgeChunk" SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
			 WHERE source_type = $1 AND source_id = $2 AND is_active`, [sourceType, sourceId]);
		return result.rowCount ?? 0;
	}

	async countActive(sourceType: string): Promise<number> {
		const { rows } = await this.pool.query<{ n: string }>(
			'SELECT count(*) AS n FROM "AiKnowledgeChunk" WHERE source_type = $1 AND is_active', [sourceType]);
		return Number(rows[0]?.n ?? 0);
	}

	/** Filters run inside the vector query (design 6.3), with iterative HNSW scans so strict filters still fill the limit. */
	async search(q: ChunkSearch): Promise<ChunkHit[]> {
		const client = await this.pool.connect();
		try {
			await client.query('BEGIN');
			// set_config accepts the custom setting even where the extension is older; it lasts until COMMIT.
			await client.query(`SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true)`);
			const { rows } = await client.query<{ source_type: string, source_id: string, chunk_index: number, content: string, trust: 'official' | 'staff_written', distance: number }>(
				`SELECT source_type, source_id, chunk_index, content, trust, (embedding <=> $1::vector)::float8 AS distance
				 FROM "AiKnowledgeChunk"
				 WHERE is_active AND NOT flagged
				   AND source_type = ANY ($2::text[])
				   AND audience = ANY ($3::text[])
				   AND (valid_until IS NULL OR valid_until > now())
				   AND (faculty_ids IS NULL OR $5::text = ANY (faculty_ids))
				 ORDER BY embedding <=> $1::vector
				 LIMIT $4`,
				[toVectorLiteral(q.embedding), q.sourceTypes, q.audiences, q.limit, q.facultyId ?? null]);
			await client.query('COMMIT');
			return rows.map(r => ({ sourceType: r.source_type, sourceId: r.source_id, chunkIndex: r.chunk_index, content: r.content,
				trust: r.trust, distance: Number(r.distance) }));
		} catch (err) {
			await client.query('ROLLBACK').catch(() => {});
			throw err;
		} finally {
			client.release();
		}
	}
}
