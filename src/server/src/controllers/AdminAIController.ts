import type { Request, Response } from 'express';
import { fail, ok, paged } from '../helper/adminResponses.ts';
import type { AdminAIService } from '../services/AdminAIService.ts';
import type { AdminAiKnowledgeService } from '../services/AdminAiKnowledgeService.ts';
import { guarded } from './AdminUserController.ts';

const actorOf = (res: Response) => String((res.locals.user as { sub: string }).sub);
const query = (req: Request) => req.query as Record<string, unknown>;

/**
 * HTTP handling of the AI administration endpoints, mounted at <code>/api/v1/admin/ai</code> (specs/003 FR-025 to
 * FR-027, contracts/ai-admin-api.md, T048). Admin envelope <code>{ success, data }</code> with camelCase fields, like
 * the AI flag queue.
 *
 * @response (every handler)
 * - `400 VALIDATION_FAILED` - A bad query or body; `errors[]` names each field
 * - `401 UNAUTHENTICATED`, `403 FORBIDDEN` (no `ai.usage.read` or `ai.settings.manage`), `405 METHOD_NOT_ALLOWED`,
 *   `415 UNSUPPORTED_MEDIA_TYPE` (PUT without JSON), `503 SERVICE_UNAVAILABLE`
 */
export class AdminAIController {
	private readonly service: AdminAIService;
	private readonly mayReviewFlags: (userId: string) => Promise<boolean>;
	private readonly knowledgeService?: AdminAiKnowledgeService;

	constructor(service: AdminAIService, mayReviewFlags: (userId: string) => Promise<boolean>, knowledge?: AdminAiKnowledgeService) {
		this.service = service;
		this.mayReviewFlags = mayReviewFlags;
		this.knowledgeService = knowledge;
	}

	/** <code>GET /api/v1/admin/ai/knowledge?sourceType=&flagged=</code> (<code>ai.knowledge.manage</code>): uploaded sources with chunk and flag counts. */
	knowledge = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_knowledge_list', async () => {
		if (!this.knowledgeService) return fail(res, 503, 'SERVICE_UNAVAILABLE', 'Knowledge management is not configured');
		const out = await this.knowledgeService.list(query(req));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, out.items);
	});

	/**
	 * <code>POST /api/v1/admin/ai/knowledge</code>: uploads or replaces one document (≤ 200 KB) and indexes it.
	 * <code>201</code> with <code>{ sourceId, chunks, flaggedChunks }</code>; <code>429 AI_QUOTA_EXCEEDED</code> (with
	 * <code>Retry-After</code>) when the embedding quota is used up, <code>503</code> when the embedding service fails otherwise.
	 * Either may carry an <code>errors[]</code> entry with code <code>PARTIALLY_INDEXED</code> when some pieces were already saved.
	 */
	uploadKnowledge = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_knowledge_upload', async () => {
		if (!this.knowledgeService) return fail(res, 503, 'SERVICE_UNAVAILABLE', 'Knowledge management is not configured');
		const out = await this.knowledgeService.upload(req.body, actorOf(res));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		if (out.kind === 'unavailable') {
			const partial = out.saved > 0 ? [{ field: 'contentMd', code: 'PARTIALLY_INDEXED',
				message: `${out.saved} of ${out.total} changed pieces were saved before it stopped. Upload the same document again to finish.` }] : undefined;
			if (!out.quota) return fail(res, 503, 'SERVICE_UNAVAILABLE', 'The embedding service is unavailable, please try again later', partial);
			const retry = Math.max(1, Math.ceil(out.retryAfterSeconds ?? 60));
			res.set('Retry-After', String(retry));
			return fail(res, 429, 'AI_QUOTA_EXCEEDED', `The embedding quota is used up. Try again in ${retry} seconds.`, partial);
		}
		ok(res, { sourceId: out.sourceId, chunks: out.chunks, flaggedChunks: out.flaggedChunks }, 201);
	});

	/** <code>DELETE /api/v1/admin/ai/knowledge/:sourceType/:sourceId</code> with <code>{ "reason": "…" }</code>: the source's chunks stop being used. <code>204</code>. */
	removeKnowledge = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_knowledge_delete', async () => {
		if (!this.knowledgeService) return fail(res, 503, 'SERVICE_UNAVAILABLE', 'Knowledge management is not configured');
		const out = await this.knowledgeService.remove(String(req.params.sourceType), String(req.params.sourceId), req.body, actorOf(res));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This knowledge source does not exist');
		res.status(204).end();
	});

	/**
	 * <code>GET /api/v1/admin/ai/usage/summary?from=&to=</code> (<code>ai.usage.read</code>): totals for the range
	 * (default the last 30 days) and this month's cost against the budget.
	 *
	 * @example <caption>Response (200)</caption>
	 * { "success": true, "data": { "requests": 120, "uniqueUsers": 31, "inputTokens": 90000, "outputTokens": 21000, "costUsd": 0.08,
	 *   "blocked": 4, "byOutcome": { "answered": 110, "blocked_input": 4, "busy": 6 }, "latencyMs": { "p50": 2100, "p95": 5400 },
	 *   "budgetUsd": 5, "monthCostUsd": 0.31, "budgetUsedPercent": 6.2 } }
	 */
	summary = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_usage_summary', async () => {
		const out = await this.service.summary(query(req));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, out.summary);
	});

	/** <code>GET /api/v1/admin/ai/usage/series?groupBy=day|topic|outcome|role&from=&to=</code>: <code>[{ key, requests, costUsd, blocked }]</code>. */
	series = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_usage_series', async () => {
		const out = await this.service.series(query(req));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, out.items);
	});

	/** <code>GET /api/v1/admin/ai/usage/top-users?by=requests|blocked&limit=10</code>: <code>[{ userId, fullName, requests, blocked, units }]</code>. */
	topUsers = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_usage_top_users', async () => {
		const out = await this.service.topUsers(query(req));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, out.items);
	});

	/** <code>GET /api/v1/admin/ai/requests?userId=&outcome=&topic=&from=&to=&page=1&pageSize=50</code>: request metadata, newest first, never content. */
	requests = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_request_list', async () => {
		const out = await this.service.requests(query(req));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, paged(out.items, out.page, out.limit, out.total));
	});

	/**
	 * <code>GET /api/v1/admin/ai/requests/:requestId</code>: one row with its tool calls and flag. The flag's redacted
	 * question and reply are included only when the caller also holds <code>ai.flags.review</code>.
	 */
	request = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_request_get', async () => {
		const detail = await this.service.request(String(req.params.requestId), await this.mayReviewFlags(actorOf(res)));
		if (!detail) return fail(res, 404, 'NOT_FOUND', 'This request does not exist');
		ok(res, detail);
	});

	/** <code>GET /api/v1/admin/ai/settings</code> (<code>ai.settings.manage</code>): every <code>ai.*</code> setting as a typed value. */
	settings = (_req: Request, res: Response): Promise<void> => guarded(res, 'ai_settings_get', async () => {
		ok(res, await this.service.settings());
	});

	/**
	 * <code>PUT /api/v1/admin/ai/settings</code> with <code>{ "changes": { "ai.enabled": false }, "reason": "…" }</code>:
	 * changes the settings in one transaction with one <code>AuditLog</code> row. Takes effect within 10 s.
	 */
	updateSettings = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_settings_update', async () => {
		const out = await this.service.updateSettings(req.body, actorOf(res));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, { settings: out.settings });
	});

	/** <code>GET /api/v1/admin/ai/users/:userId/quota</code>: the user's overrides (or defaults), both bars and any pause. <code>404</code> for an unknown user. */
	quota = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_user_quota_get', async () => {
		const view = await this.service.quota(String(req.params.userId));
		if (!view) return fail(res, 404, 'NOT_FOUND', 'This user does not exist');
		ok(res, view);
	});

	/**
	 * <code>PUT /api/v1/admin/ai/users/:userId/quota</code> with
	 * <code>{ "limit5h": 80000 | null, "limitWeek": null, "aiDisabled": false, "clearCooldown": true, "reason": "…" }</code>
	 * (every field but <code>reason</code> optional, at least one change): one <code>AuditLog</code> row.
	 */
	updateQuota = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_user_quota_update', async () => {
		const out = await this.service.updateQuota(String(req.params.userId), req.body, actorOf(res));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This user does not exist');
		ok(res, out.quota);
	});
}
