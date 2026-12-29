import type { NextFunction, Request, Response } from 'express';
import { AIService } from '../services/AIService.ts';
import { validatePromptRequest } from '../helper/validatePromptRequest.ts';
import { generate400Response } from '../helper/generate400Response.ts';
import type { AIIdentity } from '../types/AIIdentity.ts';
import type { HistorySigner } from '../ai/history/HistorySigner.ts';

/** HTTP handling for the AI endpoint: validate the body, call AIService, send the response. */
export class AIController {
	private readonly service: AIService;
	private readonly signer: HistorySigner;

	constructor(service: AIService, signer: HistorySigner) {
		this.service = service;
		this.signer = signer;
	}

	/**
	 * Handler for <code>/api/ai/chat</code> and its alias <code>/api/ai/prompt</code>. Requires the <code>ai.chat</code> permission. Sends the student's message (and, optionally, the earlier turns of the conversation) to the AI Student Assistant and returns its answer. The server does not store conversations, so the client must send the earlier turns with every request. Requires a Bearer access token. Each user may send at most 10 requests per minute. Supports <code>POST</code> requests.
	 * @param {Request} req - Express request. The JSON body is <code>{ "message": string, "history"?: { "role": "user" | "assistant", "text": string }[] }</code>. <code>message</code> is 1-2000 characters; <code>history</code> has at most 20 turns of 1-2000 characters each, oldest first. Every <code>assistant</code> turn must carry the <code>signature</code> the server returned with that reply, unchanged, otherwise <code>400 history[i].signature is invalid</code>. Every 400 also carries <code>reason</code>: <code>stale_history</code> (a signature did not match, so the conversation must start again), <code>too_long</code> (only length problems) or <code>invalid</code>.
	 * @param {Response} res - Express response.
	 * @param {NextFunction} next - Express next function.
	 * @returns {Promise<void>}
	 *
	 * @example <caption>cURL (first message, no history)</caption>
	 * curl -X POST \
	 * --header 'Content-Type:application/json' \
	 * --header 'Authorization: Bearer <access token>' \
	 * --data '{"message": "How do I earn training points?"}' \
	 * http://localhost:8080/api/ai/prompt
	 *
	 * @example <caption>Response (200, answer)</caption>
	 * {
	 *   "success": true,
	 *   "statusCode": 200,
	 *   "payload": {
	 *     "message": "Prompt answered (OK)",
	 *     "data": {
	 *       "reply": "You earn training points by joining verified activities such as volunteering, clubs and academic events...",
	 *       "blocked": false,
	 *       "request_id": "6f1c2a9e-0b7d-4a51-9c43-2f8e1d5a7b10",
	 *       "signature": "Qm9Ff2...b64url"
	 *     }
	 *   }
	 * }
	 *
	 * @example <caption>cURL (follow-up, with history)</caption>
	 * curl -X POST \
	 * --header 'Content-Type:application/json' \
	 * --header 'Authorization: Bearer <access token>' \
	 * --data '{"message": "Tell me more about the second one", "history": [{"role": "user", "text": "Which volunteer clubs can I join?"}, {"role": "assistant", "text": "Two popular ones are the Green Summer Club and the Blood Donation Club.", "signature": "<signature from that reply>"}]}' \
	 * http://localhost:8080/api/ai/prompt
	 *
	 * @example <caption>Response (200, follow-up answer)</caption>
	 * {
	 *   "success": true,
	 *   "statusCode": 200,
	 *   "payload": {
	 *     "message": "Prompt answered (OK)",
	 *     "data": {
	 *       "reply": "The Blood Donation Club runs a donation day each semester...",
	 *       "blocked": false,
	 *       "request_id": "6f1c2a9e-0b7d-4a51-9c43-2f8e1d5a7b10",
	 *       "signature": "Qm9Ff2...b64url"
	 *     }
	 *   }
	 * }
	 *
	 * @example <caption>Response (200, blocked by AI safety filter)</caption>
	 * {
	 *   "success": true,
	 *   "statusCode": 200,
	 *   "payload": {
	 *     "message": "Prompt answered (OK)",
	 *     "data": {
	 *       "reply": "Sorry, I can't help with that request. I can answer questions about student activities, training points and university procedures.",
	 *       "blocked": true
	 *     }
	 *   }
	 * }
	 *
	 * @example <caption>Response (400, invalid body: '{"message": "   ", "history": [{"role": "bot", "text": "hi"}]}')</caption>
	 * {
	 *   "success": false,
	 *   "statusCode": 400,
	 *   "payload": {
	 *     "message": "Invalid prompt request (BAD_REQUEST)",
	 *     "data": {
	 *       "details": [
	 *         "message must not be empty",
	 *         "history[0].role must be \"user\" or \"assistant\""
	 *       ],
	 *       "reason": "invalid"
	 *     }
	 *   }
	 * }
	 *
	 * @example <caption>Response (429, 11th request within a minute; header Retry-After: 42)</caption>
	 * {
	 *   "success": false,
	 *   "statusCode": 429,
	 *   "payload": {
	 *     "message": "Too many requests, please try again in 42 seconds (TOO_MANY_REQUESTS)"
	 *   }
	 * }
	 *
	 * @example <caption>Response (503, AI service down or out of quota)</caption>
	 * {
	 *   "success": false,
	 *   "statusCode": 503,
	 *   "payload": {
	 *     "message": "AI assistant is temporarily unavailable, please try again later (SERVICE_UNAVAILABLE)"
	 *   }
	 * }
	 *
	 * @response
	 * - `200 OK` - Successful request. If the AI refuses for safety reasons, `blocked` is `true` and `reply` is a fixed polite refusal
	 * - `400 BAD_REQUEST` - Invalid body; `payload.data.details` lists every problem (missing/blank/too long message, bad history, missing or wrong signature on an assistant turn)
	 * - `401 UNAUTHORIZED` - Missing, malformed or invalid Bearer token
	 * - `403 FORBIDDEN` - The caller's roles do not include the `ai.chat` permission
	 * - `405 METHOD_NOT_ALLOWED` - The endpoint does not support the HTTP method specified
	 * - `413 PAYLOAD_TOO_LARGE` - The body is over 16 KB
 * - `415 UNSUPPORTED_MEDIA_TYPE` - Content-Type is not exactly `application/json`
	 * - `429 TOO_MANY_REQUESTS` - More than 10 requests in a minute; see the `Retry-After` header
	 * - `503 SERVICE_UNAVAILABLE` - The AI service is down, slow, out of free quota or not configured; try again later (`Retry-After: 30` when the quota is used up)
	 */
	prompt = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
		// set by the LoadIdentity middleware, which always runs before this handler
		const identity = res.locals.identity as AIIdentity;
		// Every assistant turn must be a reply this server signed for this user (contract R6).
		const validation = validatePromptRequest(req.body,
			(text, signature, activityIds) => this.signer.verify(identity.userId, text, signature, activityIds));
		if (!validation.ok) {
			const response = generate400Response('Invalid prompt request', validation.details);
			// The client words its message from the reason: only a too-long text asks the student to shorten it.
			response.payload.data = { details: validation.details, reason: validation.reason };
			return void res.status(response.statusCode).json(response.get());
		}

		const { response, retryAfterSeconds } = await this.service.prompt(validation.value, identity);
		if (retryAfterSeconds !== undefined) {
			res.set('Retry-After', String(retryAfterSeconds));
		}
		return void res.status(response.statusCode).json(response.get());
	}

	/**
	 * Handler for <code>GET /api/v1/ai/me/quota</code> (also <code>/api/ai/me/quota</code>). Requires the <code>ai.chat</code> permission. Returns the caller's two usage bars (5-hour and weekly), any pause and whether the assistant is on for them. Uses no units and is not rate limited. Supports <code>GET</code> requests.
	 * @param {Request} _req - Express request (no body or query).
	 * @param {Response} res - Express response.
	 * @returns {Promise<void>}
	 *
	 * @example <caption>cURL</caption>
	 * curl --header 'Authorization: Bearer <access token>' http://localhost:8080/api/v1/ai/me/quota
	 *
	 * @example <caption>Response (200)</caption>
	 * {
	 *   "success": true,
	 *   "statusCode": 200,
	 *   "payload": {
	 *     "message": "AI usage (OK)",
	 *     "data": {
	 *       "5h": { "used": 14200, "limit": 200000, "resets_at": "2026-12-21T07:30:00.000Z" },
	 *       "week": { "used": 120500, "limit": 1000000, "resets_at": "2026-12-27T17:00:00.000Z" },
	 *       "paused_until": null,
	 *       "enabled": true
	 *     }
	 *   }
	 * }
	 *
	 * @response
	 * - `200 OK` - Both bars; `5h.resets_at` is null when no 5-hour window is running
	 * - `401 UNAUTHORIZED` - Missing, malformed or invalid Bearer token
	 * - `403 FORBIDDEN` - The caller's roles do not include the `ai.chat` permission
	 * - `405 METHOD_NOT_ALLOWED` - Only GET is allowed
	 * - `503 SERVICE_UNAVAILABLE` - The AI settings or usage rows could not be read
	 */
	quota = async (_req: Request, res: Response): Promise<void> => {
		const identity = res.locals.identity as AIIdentity;
		const { response } = await this.service.quota(identity);
		return void res.status(response.statusCode).json(response.get());
	}
}
