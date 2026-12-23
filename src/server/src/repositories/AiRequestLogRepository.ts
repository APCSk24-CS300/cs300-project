import type { Pool } from 'pg';
import type { AIOutcome } from '../types/ChatResult.ts';

/** One AiRequestLog row. Never contains the question or the answer (FR-024, FR-031). */
export interface RequestLogRow {
	requestId: string,
	userId: string,
	role: string,
	facultyId: string | null,
	activityId?: string | null,
	semesterId?: number | null,
	topic: string,
	outcome: AIOutcome,
	blockReason?: string | null,
	ruleHits?: string[] | null,
	model?: string | null,
	promptVersion: string,
	inputTokens: number,
	outputTokens: number,
	classifierTokens: number,
	embeddingTokens: number,
	units: number,
	costUsd: number,
	latencyMs: number,
	llmLatencyMs?: number | null,
	retrievalMs?: number | null,
	toolRounds: number,
	sourceCount: number
}

/** One AiToolCall row: a lookup the model asked for during a request. */
export interface ToolCallRow {
	toolName: string,
	arguments: Record<string, unknown>,   // as the model sent them, free text redacted (UsageLogger.argumentsForLog, FR-031); never contains an identity
	allowed: boolean,
	rowCount: number | null,
	durationMs: number
}

export interface RequestLogStore {
	insert(row: RequestLogRow): Promise<void>,
	insertToolCalls?(requestId: string, calls: ToolCallRow[]): Promise<void>
}

/** Input blocks that count toward a pause (FR-020): the classifier's and the rule filter's flagged verdicts. */
export const PAUSE_BLOCK_REASONS = ['classifier_injection', 'classifier_other_person_data', 'rule_injection', 'rule_sql_probe'];

/** RequestLogStore over the AiRequestLog table (ai_gateway role). */
export class AiRequestLogRepository implements RequestLogStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	/**
	 * Inserts one row into <code>AiRequestLog</code> with a parameterized query. Runs as the <code>ai_gateway</code> database role, which may insert into this table but not change or delete rows. Throws on a database error; <code>UsageLogger</code> catches it.
	 * @param {RequestLogRow} r - The row. Never contains the message or the reply.
	 * @returns {Promise<void>}
	 *
	 * @example <caption>Usage</caption>
	 * await new AiRequestLogRepository(getAiPool()).insert({
	 *   requestId: '6f1c2a9e-0b7d-4a51-9c43-2f8e1d5a7b10', userId: '23127001', role: 'student', facultyId: 'IT',
	 *   topic: 'unclassified', outcome: 'answered', model: 'gemini-2.5-flash', promptVersion: 'v1',
	 *   inputTokens: 1000, outputTokens: 200, classifierTokens: 0, embeddingTokens: 0, units: 1200,
	 *   costUsd: 0.0008, latencyMs: 2350, toolRounds: 0, sourceCount: 0
	 * });
	 *
	 * @example <caption>Row in the database</caption>
	 * request_id | user_id  | role    | outcome  | units | cost_usd | latency_ms
	 * 6f1c2a9e-… | 23127001 | student | answered | 1200  | 0.000800 | 2350
	 */
	async insert(r: RequestLogRow): Promise<void> {
		await this.pool.query(
			`INSERT INTO "AiRequestLog" (request_id, user_id, role, faculty_id, activity_id, semester_id, topic,
				outcome, block_reason, rule_hits, model, prompt_version, input_tokens, output_tokens,
				classifier_tokens, embedding_tokens, units, cost_usd, latency_ms, llm_latency_ms, retrieval_ms,
				tool_rounds, source_count)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
				$21, $22, $23)`,
			[r.requestId, r.userId, r.role, r.facultyId, r.activityId ?? null, r.semesterId ?? null, r.topic,
			 r.outcome, r.blockReason ?? null, r.ruleHits ?? null, r.model ?? null, r.promptVersion,
			 r.inputTokens, r.outputTokens, r.classifierTokens, r.embeddingTokens, r.units, r.costUsd,
			 r.latencyMs, r.llmLatencyMs ?? null, r.retrievalMs ?? null, r.toolRounds, r.sourceCount]);
	}

	/**
	 * Times of the user's flagged requests since a moment: rows blocked by the input classifier as an injection attempt or a question about another person (FR-020). Reads only metadata, so <code>ai_gateway</code> needs no grant on AiFlag.
	 * @param {string} userId - The verified caller.
	 * @param {Date} since - The earliest time to include.
	 * @returns {Promise<Date[]>} Oldest first.
	 *
	 * @example <caption>Usage</caption>
	 * await repo.flaggedRequestTimes('23127001', new Date(Date.now() - FLAG_LOOKBACK_MS));
	 */
	async flaggedRequestTimes(userId: string, since: Date): Promise<Date[]> {
		const { rows } = await this.pool.query<{ created_at: Date }>(
			`SELECT created_at FROM "AiRequestLog"
			 WHERE user_id = $1 AND outcome = 'blocked_input' AND created_at >= $2
			   AND block_reason = ANY($3)
			 ORDER BY created_at`,
			[userId, since, PAUSE_BLOCK_REASONS]);
		return rows.map(r => r.created_at);
	}

	/** Inserts the request's tool calls; call after insert() because of the foreign key. */
	/**
	 * Model calls made since a time, for the project day counter (ProjectLimiter): one per request that reached the
	 * model plus one per tool round. Requests that failed at the provider count too.
	 */
	async modelCallsSince(since: Date): Promise<number> {
		const { rows } = await this.pool.query<{ n: string | null }>(
			`SELECT COALESCE(sum(1 + tool_rounds), 0) AS n FROM "AiRequestLog"
			 WHERE created_at >= $1 AND (model IS NOT NULL OR block_reason LIKE 'llm\\_%')`, [since]);
		return Number(rows[0]?.n ?? 0);
	}

	/**
	 * Estimated cost of the requests made since a time (the monthly budget, design 7.4). Runs as ai_gateway.
	 */
	async costSince(since: Date): Promise<number> {
		const { rows } = await this.pool.query<{ cost: string | null }>(
			'SELECT COALESCE(sum(cost_usd), 0) AS cost FROM "AiRequestLog" WHERE created_at >= $1', [since]);
		return Number(rows[0]?.cost ?? 0);
	}

	async insertToolCalls(requestId: string, calls: ToolCallRow[]): Promise<void> {
		for (const c of calls) {
			await this.pool.query(
				`INSERT INTO "AiToolCall" (request_id, tool_name, arguments, allowed, row_count, duration_ms)
				 VALUES ($1, $2, $3, $4, $5, $6)`,
				[requestId, c.toolName, JSON.stringify(c.arguments), c.allowed, c.rowCount, c.durationMs]);
		}
	}
}
