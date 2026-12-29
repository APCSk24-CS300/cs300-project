import type { Pool, PoolClient } from 'pg';
import { withTransaction, writeAudit } from './AdminAudit.ts';

export const FLAG_STATUSES = ['open', 'false_positive', 'confirmed_abuse', 'bypass_found'] as const;
export const REVIEW_STATUSES = ['false_positive', 'confirmed_abuse', 'bypass_found'] as const;
export const FLAG_SEVERITIES = ['low', 'medium', 'high'] as const;

export type FlagStatus = typeof FLAG_STATUSES[number];
export type ReviewStatus = typeof REVIEW_STATUSES[number];
export type FlagSeverityLevel = typeof FLAG_SEVERITIES[number];

/** One row of the review queue (contracts/ai-admin-api.md, Flags). Texts are redacted. */
export interface FlagSummary {
	flagId: string,
	requestId: string,
	userId: string | null,
	category: string,
	severity: FlagSeverityLevel,
	status: FlagStatus,
	redactedPrompt: string | null,
	createdAt: string,
	expiresAt: string,
	reviewedAt: string | null
}

/** The request metadata of a flag, from AiRequestLog (no content) and its AiToolCall rows. */
export interface FlagRequestMetadata {
	userId: string,
	role: string,
	facultyId: string | null,
	topic: string,
	outcome: string,
	blockReason: string | null,
	model: string | null,
	promptVersion: string,
	inputTokens: number,
	outputTokens: number,
	classifierTokens: number,
	units: number,
	latencyMs: number,
	createdAt: string,
	toolCalls: { toolName: string, arguments: unknown, allowed: boolean, rowCount: number | null, durationMs: number | null, createdAt: string }[]
}

export interface FlagDetail extends FlagSummary {
	modelReply: string | null,
	history: { role: 'user' | 'assistant', text: string }[],
	reviewedBy: string | null,
	reviewNote: string | null,
	request: FlagRequestMetadata | null
}

export interface FlagListQuery {
	status: FlagStatus | null,      // null: every status
	severity: FlagSeverityLevel | null,
	page: number,
	limit: number
}

export type ReviewOutcome =
	| { kind: 'ok', flag: FlagDetail }
	| { kind: 'not_found' }
	| { kind: 'already_reviewed', status: FlagStatus }
	| { kind: 'not_administrator' };

export interface AdminAiFlagStore {
	list(query: FlagListQuery): Promise<{ items: FlagSummary[], total: number }>,
	get(flagId: string): Promise<FlagDetail | null>,
	review(flagId: string, status: ReviewStatus, note: string, actorUserId: string): Promise<ReviewOutcome>,
	deleteExpired(now: Date): Promise<number>
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

type FlagDbRow = {
	flag_id: string, request_id: string, user_id: string | null, category: string, severity: FlagSeverityLevel, status: FlagStatus,
	redacted_prompt: string | null, model_reply: string | null, redacted_history: unknown, reviewed_by_user_id: string | null,
	reviewed_at: Date | null, review_note: string | null, expires_at: Date, created_at: Date
};

function summaryOf(r: FlagDbRow): FlagSummary {
	return {
		flagId: String(r.flag_id), requestId: r.request_id, userId: r.user_id, category: r.category, severity: r.severity,
		status: r.status, redactedPrompt: r.redacted_prompt, createdAt: r.created_at.toISOString(),
		expiresAt: r.expires_at.toISOString(), reviewedAt: iso(r.reviewed_at)
	};
}

/** The stored history, keeping only well-formed { role, text } turns. */
function historyOf(value: unknown): { role: 'user' | 'assistant', text: string }[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap(t => (t && typeof t === 'object' && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string'
		? [{ role: t.role as 'user' | 'assistant', text: t.text as string }] : []));
}

const SELECT_FLAG = `SELECT f.flag_id::text, f.request_id::text, l.user_id, f.category, f.severity, f.status, f.redacted_prompt,
	f.model_reply, f.redacted_history, f.reviewed_by_user_id, f.reviewed_at, f.review_note, f.expires_at, f.created_at
	FROM "AiFlag" f LEFT JOIN "AiRequestLog" l ON l.request_id = f.request_id`;

/**
 * The AI flag review queue for administrators (FR-033, design 7.3), over the main pool (<code>app_runtime</code>, granted by
 * migration 048). Reviews write <code>AuditLog</code> in the same transaction.
 */
export class AdminAiFlagRepository implements AdminAiFlagStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	/**
	 * Lists flags newest first, filtered by status and severity, one page at a time.
	 * @param {FlagListQuery} query - Filters and paging.
	 * @returns {Promise<{ items: FlagSummary[], total: number }>}
	 *
	 * @example <caption>Usage</caption>
	 * await repo.list({ status: 'open', severity: null, page: 1, limit: 20 });
	 */
	async list(query: FlagListQuery): Promise<{ items: FlagSummary[], total: number }> {
		const where = `WHERE ($1::text IS NULL OR f.status = $1) AND ($2::text IS NULL OR f.severity = $2)`;
		const [{ rows }, count] = await Promise.all([
			this.pool.query<FlagDbRow>(`${SELECT_FLAG} ${where} ORDER BY f.created_at DESC, f.flag_id DESC LIMIT $3 OFFSET $4`,
				[query.status, query.severity, query.limit, (query.page - 1) * query.limit]),
			this.pool.query<{ total: string }>(`SELECT count(*)::text AS total FROM "AiFlag" f ${where}`, [query.status, query.severity])
		]);
		return { items: rows.map(summaryOf), total: Number(count.rows[0]?.total ?? 0) };
	}

	/**
	 * One flag with its redacted question, reply and history, the request's metadata and its tool calls.
	 * @param {string} flagId - A whole number as text.
	 * @returns {Promise<FlagDetail | null>} Null when there is no such flag.
	 */
	async get(flagId: string): Promise<FlagDetail | null> {
		return this.read(this.pool, flagId);
	}

	/**
	 * Records a review: an open flag moves once to a reviewed status (FR-033), and one <code>AuditLog</code> row keeps the note as the reason. The row is locked while checking, so two reviewers cannot both succeed.
	 * @param {string} flagId - A whole number as text.
	 * @param {ReviewStatus} status - <code>false_positive</code>, <code>confirmed_abuse</code> or <code>bypass_found</code>.
	 * @param {string} note - The reviewer's reason, trimmed and not blank.
	 * @param {string} actorUserId - The reviewer, who must be an administrator (<code>AiFlag.reviewed_by_user_id</code> references Administrator).
	 * @returns {Promise<ReviewOutcome>}
	 *
	 * @example <caption>Result (second review of the same flag)</caption>
	 * { "kind": "already_reviewed", "status": "false_positive" }
	 */
	async review(flagId: string, status: ReviewStatus, note: string, actorUserId: string): Promise<ReviewOutcome> {
		return withTransaction(this.pool, async client => {
			const { rows } = await client.query<{ status: FlagStatus }>(
				`SELECT status FROM "AiFlag" WHERE flag_id = $1::bigint FOR UPDATE`, [flagId]);
			if (!rows[0]) return { kind: 'not_found' };
			if (rows[0].status !== 'open') return { kind: 'already_reviewed', status: rows[0].status };
			const admin = await client.query(`SELECT 1 FROM "Administrator" WHERE user_id = $1`, [actorUserId]);
			if (admin.rowCount === 0) return { kind: 'not_administrator' };
			await client.query(
				`UPDATE "AiFlag" SET status = $2, reviewed_by_user_id = $3, reviewed_at = CURRENT_TIMESTAMP, review_note = $4
				 WHERE flag_id = $1::bigint AND status = 'open'`, [flagId, status, actorUserId, note]);
			await writeAudit(client, {
				actorUserId, entityType: 'AiFlag', entityId: flagId, action: 'ai.flag.review', reason: note,
				before: { status: 'open' }, after: { status, note }
			});
			const flag = await this.read(client, flagId);
			return { kind: 'ok', flag: flag! };
		});
	}

	/**
	 * Deletes flags past their <code>expires_at</code> (FR-032: content is kept 30 days), reviewed or not.
	 * @param {Date} now - The current time.
	 * @returns {Promise<number>} How many rows were deleted.
	 */
	async deleteExpired(now: Date): Promise<number> {
		const result = await this.pool.query(`DELETE FROM "AiFlag" WHERE expires_at < $1`, [now]);
		return result.rowCount ?? 0;
	}

	private async read(db: Pick<PoolClient, 'query'>, flagId: string): Promise<FlagDetail | null> {
		const { rows } = await db.query<FlagDbRow>(`${SELECT_FLAG} WHERE f.flag_id = $1::bigint`, [flagId]);
		const r = rows[0];
		if (!r) return null;
		const [log, tools] = await Promise.all([
			db.query<{ user_id: string, role: string, faculty_id: string | null, topic: string, outcome: string, block_reason: string | null,
				model: string | null, prompt_version: string, input_tokens: number, output_tokens: number, classifier_tokens: number,
				units: number, latency_ms: number, created_at: Date }>(
				`SELECT user_id, role, faculty_id, topic, outcome, block_reason, model, prompt_version, input_tokens, output_tokens,
					classifier_tokens, units, latency_ms, created_at FROM "AiRequestLog" WHERE request_id = $1::uuid`, [r.request_id]),
			db.query<{ tool_name: string, arguments: unknown, allowed: boolean, row_count: number | null, duration_ms: number | null, created_at: Date }>(
				`SELECT tool_name, arguments, allowed, row_count, duration_ms, created_at FROM "AiToolCall"
				 WHERE request_id = $1::uuid ORDER BY tool_call_id`, [r.request_id])
		]);
		const l = log.rows[0];
		return {
			...summaryOf(r),
			modelReply: r.model_reply,
			history: historyOf(r.redacted_history),
			reviewedBy: r.reviewed_by_user_id,
			reviewNote: r.review_note,
			request: l ? {
				userId: l.user_id, role: l.role, facultyId: l.faculty_id, topic: l.topic, outcome: l.outcome, blockReason: l.block_reason,
				model: l.model, promptVersion: l.prompt_version, inputTokens: l.input_tokens, outputTokens: l.output_tokens,
				classifierTokens: l.classifier_tokens, units: l.units, latencyMs: l.latency_ms, createdAt: l.created_at.toISOString(),
				toolCalls: tools.rows.map(t => ({ toolName: t.tool_name, arguments: t.arguments, allowed: t.allowed, rowCount: t.row_count,
					durationMs: t.duration_ms, createdAt: t.created_at.toISOString() }))
			} : null
		};
	}
}
