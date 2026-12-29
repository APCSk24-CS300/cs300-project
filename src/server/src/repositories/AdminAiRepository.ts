import type { Pool, PoolClient } from 'pg';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import { EFFECTIVE_PERMISSION_JOINS } from './effectivePermissions.ts';
import type { UsageWindowRow } from '../ai/limits/UsageBars.ts';
import type { UserQuotaRow } from './AiUserQuotaRepository.ts';
import { PAUSE_BLOCK_REASONS } from './AiRequestLogRepository.ts';
import type { BudgetAlertStore } from '../ai/limits/BudgetGuard.ts';
import { BUDGET_ALERT_SETTING } from '../ai/limits/BudgetGuard.ts';

/** Outcomes the safety checks produce (the "blocked" count of the dashboard). */
export const BLOCKED_OUTCOMES = ['refused_off_topic', 'blocked_input', 'blocked_output'] as const;
export const SERIES_GROUPS = ['day', 'topic', 'outcome', 'role'] as const;
export type SeriesGroup = typeof SERIES_GROUPS[number];

export interface UsageRange { from: Date, to: Date }

export interface UsageSummary {
	requests: number,
	uniqueUsers: number,
	inputTokens: number,
	outputTokens: number,
	costUsd: number,
	blocked: number,
	byOutcome: Record<string, number>,
	latencyMs: { p50: number | null, p95: number | null }
}

export interface SeriesPoint { key: string, requests: number, costUsd: number, blocked: number }
export interface TopUser { userId: string, fullName: string | null, requests: number, blocked: number, units: number }

/** One AiRequestLog row as administrators see it: metadata only, never content. */
export interface RequestRow {
	requestId: string, userId: string, role: string, facultyId: string | null, topic: string, outcome: string,
	blockReason: string | null, ruleHits: string[], model: string | null, promptVersion: string,
	inputTokens: number, outputTokens: number, classifierTokens: number, embeddingTokens: number, units: number,
	costUsd: number, latencyMs: number, llmLatencyMs: number | null, toolRounds: number, sourceCount: number, createdAt: string
}

export interface RequestDetail extends RequestRow {
	toolCalls: { toolName: string, arguments: unknown, allowed: boolean, rowCount: number | null, durationMs: number | null }[],
	/** The flag of the request, if any. `redactedPrompt` and `modelReply` only for callers who may review flags. */
	flag: { flagId: string, category: string, severity: string, status: string, redactedPrompt?: string | null, modelReply?: string | null } | null
}

export interface RequestFilter { userId: string | null, outcome: string | null, topic: string | null, range: UsageRange }

/** What an administrator may change on one user (contracts/ai-admin-api.md, PUT /users/:userId/quota). */
export interface QuotaPatch { limit5h?: number | null, limitWeek?: number | null, aiDisabled?: boolean, clearCooldown?: boolean }

export interface UserQuotaState {
	roles: string[],
	quota: (UserQuotaRow & { reason: string | null, updatedBy: string | null, updatedAt: Date | null }) | null,
	usage: UsageWindowRow[],
	flagTimes: Date[]
}

export interface AdminAiStore extends BudgetAlertStore {
	summary(range: UsageRange): Promise<UsageSummary>,
	costSince(since: Date): Promise<number>,
	series(range: UsageRange, groupBy: SeriesGroup): Promise<SeriesPoint[]>,
	topUsers(range: UsageRange, by: 'requests' | 'blocked', limit: number): Promise<TopUser[]>,
	listRequests(filter: RequestFilter, page: number, pageSize: number): Promise<{ items: RequestRow[], total: number }>,
	getRequest(requestId: string, withFlagContent: boolean): Promise<RequestDetail | null>,
	readSettings(): Promise<Record<string, string>>,
	writeSettings(changes: Record<string, string>, actorUserId: string, reason: string): Promise<Record<string, string>>,
	userQuota(userId: string, flagsSince: Date): Promise<UserQuotaState | null>,
	writeUserQuota(userId: string, patch: QuotaPatch, actorUserId: string, reason: string, now: Date): Promise<'ok' | 'not_found'>
}

const num = (v: unknown) => Number(v ?? 0);

type LogRow = {
	request_id: string, user_id: string, role: string, faculty_id: string | null, topic: string, outcome: string,
	block_reason: string | null, rule_hits: string[] | null, model: string | null, prompt_version: string, input_tokens: number,
	output_tokens: number, classifier_tokens: number, embedding_tokens: number, units: number, cost_usd: string, latency_ms: number,
	llm_latency_ms: number | null, tool_rounds: number, source_count: number, created_at: Date
};

const LOG_COLUMNS = `request_id::text, user_id, role, faculty_id, topic, outcome, block_reason, rule_hits, model, prompt_version,
	input_tokens, output_tokens, classifier_tokens, embedding_tokens, units, cost_usd::text, latency_ms, llm_latency_ms,
	tool_rounds, source_count, created_at`;

function rowOf(r: LogRow): RequestRow {
	return {
		requestId: r.request_id, userId: r.user_id, role: r.role, facultyId: r.faculty_id, topic: r.topic, outcome: r.outcome,
		blockReason: r.block_reason, ruleHits: r.rule_hits ?? [], model: r.model, promptVersion: r.prompt_version,
		inputTokens: r.input_tokens, outputTokens: r.output_tokens, classifierTokens: r.classifier_tokens,
		embeddingTokens: r.embedding_tokens, units: r.units, costUsd: Number(r.cost_usd), latencyMs: r.latency_ms,
		llmLatencyMs: r.llm_latency_ms, toolRounds: r.tool_rounds, sourceCount: r.source_count, createdAt: r.created_at.toISOString()
	};
}

/**
 * AI usage, request metadata, settings and per-user limits for administrators (specs/003 FR-025 to FR-027,
 * contracts/ai-admin-api.md), over the main pool as <code>app_runtime</code> (grants: migrations 052 and 053).
 * Every write records one <code>AuditLog</code> row in the same transaction.
 */
export class AdminAiRepository implements AdminAiStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async summary(range: UsageRange): Promise<UsageSummary> {
		const [totals, outcomes] = await Promise.all([
			this.pool.query<{ requests: string, unique_users: string, input_tokens: string, output_tokens: string, cost: string,
				blocked: string, p50: number | null, p95: number | null }>(
				`SELECT count(*) AS requests, count(DISTINCT user_id) AS unique_users,
				        COALESCE(sum(input_tokens), 0) AS input_tokens, COALESCE(sum(output_tokens), 0) AS output_tokens,
				        COALESCE(sum(cost_usd), 0) AS cost, count(*) FILTER (WHERE outcome = ANY($3)) AS blocked,
				        percentile_disc(0.5) WITHIN GROUP (ORDER BY latency_ms) AS p50,
				        percentile_disc(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95
				 FROM "AiRequestLog" WHERE created_at >= $1 AND created_at < $2`,
				[range.from, range.to, BLOCKED_OUTCOMES]),
			this.pool.query<{ outcome: string, n: string }>(
				`SELECT outcome, count(*) AS n FROM "AiRequestLog" WHERE created_at >= $1 AND created_at < $2 GROUP BY outcome ORDER BY outcome`,
				[range.from, range.to])
		]);
		const t = totals.rows[0]!;
		return {
			requests: num(t.requests), uniqueUsers: num(t.unique_users), inputTokens: num(t.input_tokens),
			outputTokens: num(t.output_tokens), costUsd: Number(t.cost ?? 0), blocked: num(t.blocked),
			byOutcome: Object.fromEntries(outcomes.rows.map(r => [r.outcome, num(r.n)])),
			latencyMs: { p50: t.p50 ?? null, p95: t.p95 ?? null }
		};
	}

	async costSince(since: Date): Promise<number> {
		const { rows } = await this.pool.query<{ cost: string }>(
			'SELECT COALESCE(sum(cost_usd), 0) AS cost FROM "AiRequestLog" WHERE created_at >= $1', [since]);
		return Number(rows[0]?.cost ?? 0);
	}

	async series(range: UsageRange, groupBy: SeriesGroup): Promise<SeriesPoint[]> {
		// The day is the calendar day in Asia/Saigon. Each key expression is fixed text, never caller input.
		const key = {
			day: `to_char(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`,
			topic: 'topic', outcome: 'outcome', role: 'role'
		}[groupBy];
		const { rows } = await this.pool.query<{ key: string, requests: string, cost: string, blocked: string }>(
			`SELECT ${key} AS key, count(*) AS requests, COALESCE(sum(cost_usd), 0) AS cost,
			        count(*) FILTER (WHERE outcome = ANY($3)) AS blocked
			 FROM "AiRequestLog" WHERE created_at >= $1 AND created_at < $2 GROUP BY 1 ORDER BY 1`,
			[range.from, range.to, BLOCKED_OUTCOMES]);
		return rows.map(r => ({ key: r.key, requests: num(r.requests), costUsd: Number(r.cost), blocked: num(r.blocked) }));
	}

	async topUsers(range: UsageRange, by: 'requests' | 'blocked', limit: number): Promise<TopUser[]> {
		const order = by === 'blocked' ? 'blocked DESC, requests DESC' : 'requests DESC, blocked DESC';
		const { rows } = await this.pool.query<{ user_id: string, full_name: string | null, requests: string, blocked: string, units: string }>(
			`SELECT l.user_id, u.full_name, count(*) AS requests, count(*) FILTER (WHERE l.outcome = ANY($3)) AS blocked,
			        COALESCE(sum(l.units), 0) AS units
			 FROM "AiRequestLog" l LEFT JOIN "User" u ON u.user_id = l.user_id
			 WHERE l.created_at >= $1 AND l.created_at < $2
			 GROUP BY l.user_id, u.full_name ORDER BY ${order}, l.user_id LIMIT $4`,
			[range.from, range.to, BLOCKED_OUTCOMES, limit]);
		return rows.map(r => ({ userId: r.user_id, fullName: r.full_name, requests: num(r.requests), blocked: num(r.blocked), units: num(r.units) }));
	}

	async listRequests(filter: RequestFilter, page: number, pageSize: number): Promise<{ items: RequestRow[], total: number }> {
		const where = `WHERE created_at >= $1 AND created_at < $2 AND ($3::text IS NULL OR user_id = $3)
			AND ($4::text IS NULL OR outcome = $4) AND ($5::text IS NULL OR topic = $5)`;
		const params = [filter.range.from, filter.range.to, filter.userId, filter.outcome, filter.topic];
		const [{ rows }, count] = await Promise.all([
			this.pool.query<LogRow>(`SELECT ${LOG_COLUMNS} FROM "AiRequestLog" ${where} ORDER BY created_at DESC, request_id LIMIT $6 OFFSET $7`,
				[...params, pageSize, (page - 1) * pageSize]),
			this.pool.query<{ total: string }>(`SELECT count(*) AS total FROM "AiRequestLog" ${where}`, params)
		]);
		return { items: rows.map(rowOf), total: num(count.rows[0]?.total) };
	}

	async getRequest(requestId: string, withFlagContent: boolean): Promise<RequestDetail | null> {
		const { rows } = await this.pool.query<LogRow>(`SELECT ${LOG_COLUMNS} FROM "AiRequestLog" WHERE request_id = $1::uuid`, [requestId]);
		if (!rows[0]) return null;
		const [tools, flags] = await Promise.all([
			this.pool.query<{ tool_name: string, arguments: unknown, allowed: boolean, row_count: number | null, duration_ms: number | null }>(
				`SELECT tool_name, arguments, allowed, row_count, duration_ms FROM "AiToolCall" WHERE request_id = $1::uuid ORDER BY tool_call_id`,
				[requestId]),
			this.pool.query<{ flag_id: string, category: string, severity: string, status: string, redacted_prompt: string | null, model_reply: string | null }>(
				`SELECT flag_id::text, category, severity, status, redacted_prompt, model_reply FROM "AiFlag" WHERE request_id = $1::uuid
				 ORDER BY flag_id LIMIT 1`, [requestId])
		]);
		const f = flags.rows[0];
		return {
			...rowOf(rows[0]),
			toolCalls: tools.rows.map(t => ({ toolName: t.tool_name, arguments: t.arguments, allowed: t.allowed, rowCount: t.row_count, durationMs: t.duration_ms })),
			flag: f ? { flagId: f.flag_id, category: f.category, severity: f.severity, status: f.status,
				...(withFlagContent ? { redactedPrompt: f.redacted_prompt, modelReply: f.model_reply } : {}) } : null
		};
	}

	async readSettings(): Promise<Record<string, string>> {
		return this.settingsOf(this.pool);
	}

	async writeSettings(changes: Record<string, string>, actorUserId: string, reason: string): Promise<Record<string, string>> {
		return withTransaction(this.pool, async client => {
			const keys = Object.keys(changes);
			const before = await client.query<{ setting_key: string, setting_value: string }>(
				`SELECT setting_key, setting_value FROM "SystemSetting" WHERE setting_key = ANY($1) FOR UPDATE`, [keys]);
			const old = Object.fromEntries(before.rows.map(r => [r.setting_key, r.setting_value]));
			for (const key of keys) {
				await client.query(
					`INSERT INTO "SystemSetting" (setting_key, setting_value, updated_by_user_id, updated_at)
					 VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
					 ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value,
					   updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = EXCLUDED.updated_at`,
					[key, changes[key], actorUserId]);
			}
			await writeAudit(client, {
				actorUserId, entityType: 'SystemSetting', entityId: 'ai', action: 'ai.settings.update', reason,
				before: Object.fromEntries(keys.map(k => [k, old[k] ?? null])), after: changes
			});
			return this.settingsOf(client);
		});
	}

	async userQuota(userId: string, flagsSince: Date): Promise<UserQuotaState | null> {
		const user = await this.pool.query<{ code: string }>(
			`SELECT r.code FROM "User" u LEFT JOIN "UserRole" ur ON ur.user_id = u.user_id LEFT JOIN "Role" r ON r.role_id = ur.role_id
			 WHERE u.user_id = $1`, [userId]);
		if (user.rowCount === 0) return null;
		const [quota, usage, flags] = await Promise.all([
			this.pool.query<{ limit_5h: number | null, limit_week: number | null, ai_disabled: boolean, cooldown_until: Date | null,
				pause_cleared_at: Date | null, reason: string | null, updated_by_user_id: string | null, updated_at: Date | null }>(
				`SELECT limit_5h, limit_week, ai_disabled, cooldown_until, pause_cleared_at, reason, updated_by_user_id, updated_at
				 FROM "AiUserQuota" WHERE user_id = $1`, [userId]),
			this.pool.query<{ window_type: '5h' | 'week', window_start: Date, window_end: Date, units_used: number, requests: number }>(
				`SELECT window_type, window_start, window_end, units_used, requests FROM "AiUsageWindow" WHERE user_id = $1`, [userId]),
			this.pool.query<{ created_at: Date }>(
				`SELECT created_at FROM "AiRequestLog" WHERE user_id = $1 AND outcome = 'blocked_input' AND created_at >= $2
				   AND block_reason = ANY($3) ORDER BY created_at`, [userId, flagsSince, PAUSE_BLOCK_REASONS])
		]);
		const q = quota.rows[0];
		return {
			roles: user.rows.map(r => r.code).filter((c): c is string => typeof c === 'string'),
			quota: q ? { limit5h: q.limit_5h, limitWeek: q.limit_week, aiDisabled: q.ai_disabled, cooldownUntil: q.cooldown_until,
				pauseClearedAt: q.pause_cleared_at, reason: q.reason, updatedBy: q.updated_by_user_id, updatedAt: q.updated_at } : null,
			usage: usage.rows.map(r => ({ windowType: r.window_type, windowStart: r.window_start, windowEnd: r.window_end, unitsUsed: r.units_used, requests: r.requests })),
			flagTimes: flags.rows.map(r => r.created_at)
		};
	}

	async writeUserQuota(userId: string, patch: QuotaPatch, actorUserId: string, reason: string, now: Date): Promise<'ok' | 'not_found'> {
		return withTransaction(this.pool, async client => {
			const user = await client.query('SELECT 1 FROM "User" WHERE user_id = $1', [userId]);
			if (user.rowCount === 0) return 'not_found';
			const { rows } = await client.query<{ limit_5h: number | null, limit_week: number | null, ai_disabled: boolean,
				cooldown_until: Date | null, pause_cleared_at: Date | null }>(
				`SELECT limit_5h, limit_week, ai_disabled, cooldown_until, pause_cleared_at FROM "AiUserQuota" WHERE user_id = $1 FOR UPDATE`, [userId]);
			const old = rows[0] ?? { limit_5h: null, limit_week: null, ai_disabled: false, cooldown_until: null, pause_cleared_at: null };
			const next = {
				limit_5h: patch.limit5h !== undefined ? patch.limit5h : old.limit_5h,
				limit_week: patch.limitWeek !== undefined ? patch.limitWeek : old.limit_week,
				ai_disabled: patch.aiDisabled ?? old.ai_disabled,
				cooldown_until: patch.clearCooldown ? null : old.cooldown_until,
				pause_cleared_at: patch.clearCooldown ? now : old.pause_cleared_at
			};
			await client.query(
				`INSERT INTO "AiUserQuota" (user_id, limit_5h, limit_week, ai_disabled, cooldown_until, pause_cleared_at, reason, updated_by_user_id, updated_at)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)
				 ON CONFLICT (user_id) DO UPDATE SET limit_5h = EXCLUDED.limit_5h, limit_week = EXCLUDED.limit_week,
				   ai_disabled = EXCLUDED.ai_disabled, cooldown_until = EXCLUDED.cooldown_until, pause_cleared_at = EXCLUDED.pause_cleared_at,
				   reason = EXCLUDED.reason, updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = EXCLUDED.updated_at`,
				[userId, next.limit_5h, next.limit_week, next.ai_disabled, next.cooldown_until, next.pause_cleared_at, reason, actorUserId]);
			const view = (r: typeof old) => ({ limit5h: r.limit_5h, limitWeek: r.limit_week, aiDisabled: r.ai_disabled,
				cooldownUntil: r.cooldown_until?.toISOString() ?? null, pauseClearedAt: r.pause_cleared_at?.toISOString() ?? null });
			await writeAudit(client, {
				actorUserId, entityType: 'AiUserQuota', entityId: userId, action: 'ai.user_quota.update', reason,
				before: rows[0] ? view(old) : null, after: view(next)
			});
			return 'ok';
		});
	}

	async claimAlertMonth(month: string): Promise<boolean> {
		const result = await this.pool.query(
			`INSERT INTO "SystemSetting" (setting_key, setting_value, updated_at) VALUES ($1, $2, CURRENT_TIMESTAMP)
			 ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at
			 WHERE "SystemSetting".setting_value IS DISTINCT FROM EXCLUDED.setting_value`,
			[BUDGET_ALERT_SETTING, month]);
		return (result.rowCount ?? 0) > 0;
	}

	async budgetRecipients(): Promise<string[]> {
		const { rows } = await this.pool.query<{ user_id: string }>(
			`SELECT DISTINCT u.user_id FROM "User" u
			 JOIN "UserRole" ur ON ur.user_id = u.user_id
			 ${EFFECTIVE_PERMISSION_JOINS}
			 WHERE p.code = 'ai.settings.manage' AND u.is_active IS DISTINCT FROM FALSE
			 ORDER BY u.user_id`);
		return rows.map(r => r.user_id);
	}

	private async settingsOf(db: Pick<PoolClient, 'query'>): Promise<Record<string, string>> {
		const { rows } = await db.query<{ setting_key: string, setting_value: string }>(
			`SELECT setting_key, setting_value FROM "SystemSetting" WHERE setting_key LIKE 'ai.%' ORDER BY setting_key`);
		return Object.fromEntries(rows.map(r => [r.setting_key, r.setting_value]));
	}
}
