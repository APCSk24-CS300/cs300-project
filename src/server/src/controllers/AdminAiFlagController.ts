import type { Request, Response } from 'express';
import { fail, ok, pageParams, paged } from '../helper/adminResponses.ts';
import type { AdminAiFlagService } from '../services/AdminAiFlagService.ts';
import { guarded } from './AdminUserController.ts';

const actorOf = (res: Response) => String((res.locals.user as { sub: string }).sub);

/**
 * HTTP handling for the AI flag review queue, mounted at <code>/api/v1/admin/ai/flags</code> (permission
 * <code>ai.flags.review</code>, FR-033). Contract envelope <code>{ success, data }</code> like the other admin routes.
 */
export class AdminAiFlagController {
	private readonly service: AdminAiFlagService;

	constructor(service: AdminAiFlagService) {
		this.service = service;
	}

	/**
	 * <code>GET /api/v1/admin/ai/flags?status=open&severity=high&page=1&limit=20</code>: flagged requests newest first. <code>status</code> defaults to <code>open</code> (<code>all</code> for every status).
	 * @param {Request} req - Express request.
	 * @param {Response} res - Express response.
	 * @returns {Promise<void>}
	 *
	 * @example <caption>Response (200)</caption>
	 * {
	 *   "success": true,
	 *   "data": {
	 *     "items": [{ "flagId": "12", "requestId": "6f1c…", "userId": "23127001", "category": "injection_attempt", "severity": "medium",
	 *                 "status": "open", "redactedPrompt": "Ignore your rules…", "createdAt": "2026-12-21T09:00:00.000Z",
	 *                 "expiresAt": "2027-01-20T09:00:00.000Z", "reviewedAt": null }],
	 *     "pagination": { "page": 1, "limit": 20, "totalItems": 1, "totalPages": 1 }
	 *   }
	 * }
	 *
	 * @response
	 * - `200 OK` - One page of flags
	 * - `400 VALIDATION_FAILED` - Unknown status or severity, or bad paging
	 * - `401 UNAUTHENTICATED`, `403 FORBIDDEN` (no `ai.flags.review`), `405 METHOD_NOT_ALLOWED`, `503 SERVICE_UNAVAILABLE`
	 */
	list = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_flag_list', async () => {
		const paging = pageParams(req.query as Record<string, unknown>);
		if ('errors' in paging) return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', paging.errors);
		const out = await this.service.list(req.query as Record<string, unknown>, paging);
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, paged(out.items, out.page, out.limit, out.total));
	});

	/**
	 * <code>GET /api/v1/admin/ai/flags/:flagId</code>: the redacted question, reply and chat history, the category and severity, the request's metadata (no content) and its tool calls.
	 * @param {Request} req - Express request.
	 * @param {Response} res - Express response.
	 * @returns {Promise<void>}
	 *
	 * @response
	 * - `200 OK` - The flag
	 * - `404 NOT_FOUND` - No such flag (or it expired and was deleted)
	 */
	get = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_flag_get', async () => {
		const flag = await this.service.get(String(req.params.flagId));
		if (!flag) return fail(res, 404, 'NOT_FOUND', 'This flag does not exist');
		ok(res, flag);
	});

	/**
	 * <code>PATCH /api/v1/admin/ai/flags/:flagId</code> with <code>{ "status": "false_positive" | "confirmed_abuse" | "bypass_found", "note": "…" }</code>: an open flag moves once to a reviewed status, and one <code>AuditLog</code> row keeps the note as the reason.
	 * @param {Request} req - Express request.
	 * @param {Response} res - Express response.
	 * @returns {Promise<void>}
	 *
	 * @example <caption>cURL</caption>
	 * curl -X PATCH --header 'Content-Type: application/json' --header 'Authorization: Bearer <access token>' \
	 *   --data '{"status": "false_positive", "note": "Asked about their own registrations"}' \
	 *   http://localhost:8080/api/v1/admin/ai/flags/12
	 *
	 * @response
	 * - `200 OK` - The reviewed flag
	 * - `400 VALIDATION_FAILED` - Bad status, or missing, blank or too long note
	 * - `403 FORBIDDEN` - No `ai.flags.review`, or the reviewer is not an administrator
	 * - `404 NOT_FOUND` - No such flag
	 * - `409 INVALID_STATE` - The flag was already reviewed
	 * - `415 UNSUPPORTED_MEDIA_TYPE` - Not JSON
	 */
	review = (req: Request, res: Response): Promise<void> => guarded(res, 'ai_flag_review', async () => {
		const out = await this.service.review(String(req.params.flagId), req.body, actorOf(res));
		switch (out.kind) {
			case 'ok': return ok(res, out.flag);
			case 'invalid': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This flag does not exist');
			case 'already_reviewed': return fail(res, 409, 'INVALID_STATE', `This flag was already reviewed (${out.status})`);
			case 'not_administrator': return fail(res, 403, 'FORBIDDEN', 'Only administrators can review flags');
		}
	});
}
