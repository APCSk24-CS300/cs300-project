import type { AIGateway } from '../ai/AIGateway.ts';
import type { AIIdentity } from '../types/AIIdentity.ts';
import { generate503Response } from '../helper/generate503Response.ts';
import { ServiceResponse } from '../types/ServiceResponse.ts';
import type { PromptRequest } from '../types/PromptRequest.ts';
import type { HistorySigner } from '../ai/history/HistorySigner.ts';

export interface AIServiceResult {
	response: ServiceResponse,
	retryAfterSeconds?: number   // the controller sends this as the Retry-After header
}

/**
 * Business logic of the AI endpoints, kept thin: it hands the question to the AI module
 * (`AIGateway`, specs/003) and turns the result into the shared ServiceResponse format.
 * Knows nothing about Express or Gemini.
 */
export class AIService {
	private readonly gateway: AIGateway;
	private readonly signer: HistorySigner;

	constructor(gateway: AIGateway, signer: HistorySigner) {
		this.gateway = gateway;
		this.signer = signer;
	}

	/**
	 * Service function for <code>/api/ai/chat</code> (and its alias <code>/api/ai/prompt</code>). Sends the student's message (and, optionally, the earlier turns of the conversation) to the AI Student Assistant and returns its answer. The server does not store conversations, so the client must send the earlier turns with every request. Requires a Bearer access token. Each user may send at most 10 requests per minute. Supports <code>POST</code> requests. Never throws: an AI failure becomes a <code>503</code> with a generic message, logged with time, user and error kind only (never the message or the API key).
	 * @param {PromptRequest} request - Validated request body: <code>{ "message": string, "history"?: { "role": "user" | "assistant", "text": string }[] }</code>. <code>message</code> is 1-2000 characters; <code>history</code> has at most 20 turns of 1-2000 characters each, oldest first.
	 * @param {AIIdentity} identity - The verified caller, built by the LoadIdentity middleware.
	 * @returns {Promise<AIServiceResult>} The response to send, plus <code>retryAfterSeconds</code> when the controller should set the <code>Retry-After</code> header.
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
	 *       "request_id": "6f1c2a9e-0b7d-4a51-9c43-2f8e1d5a7b10"
	 *     }
	 *   }
	 * }
	 *
	 * @example <caption>cURL (follow-up, with history)</caption>
	 * curl -X POST \
	 * --header 'Content-Type:application/json' \
	 * --header 'Authorization: Bearer <access token>' \
	 * --data '{"message": "Tell me more about the second one", "history": [{"role": "user", "text": "Which volunteer clubs can I join?"}, {"role": "assistant", "text": "Two popular ones are the Green Summer Club and the Blood Donation Club."}]}' \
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
	 *       "request_id": "6f1c2a9e-0b7d-4a51-9c43-2f8e1d5a7b10"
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
	 *       ]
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
	 * - `400 BAD_REQUEST` - Invalid body; `payload.data.details` lists every problem (missing/blank/too long message, bad history)
	 * - `401 UNAUTHORIZED` - Missing, malformed or invalid Bearer token
	 * - `403 FORBIDDEN` - The caller's roles do not include the `ai.chat` permission
	 * - `405 METHOD_NOT_ALLOWED` - The endpoint does not support the HTTP method specified
	 * - `415 UNSUPPORTED_MEDIA_TYPE` - Content-Type is not exactly `application/json`
	 * - `429 TOO_MANY_REQUESTS` - More than 10 requests in a minute; see the `Retry-After` header
	 * - `503 SERVICE_UNAVAILABLE` - The AI service is down, slow, out of free quota or not configured; try again later (`Retry-After: 30` when the quota is used up)
	 */

	async prompt(request: PromptRequest, identity: AIIdentity): Promise<AIServiceResult> {
		const result = await this.gateway.chat(identity, request);
		if (result.statusCode === 429 && result.refusal) {
			// Paused (FR-020) or a full usage bar (FR-017): data says which and until when.
			const response = new ServiceResponse;
			response.success = false;
			response.statusCode = 429;
			response.payload = { message: result.message ?? 'Too many requests', data: result.refusal };
			return { response, retryAfterSeconds: result.retryAfterSeconds };
		}
		if (result.statusCode !== 200) {
			return {
				response: generate503Response(result.message),
				retryAfterSeconds: result.retryAfterSeconds
			};
		}
		const shownIds = [...new Set([...(result.proposal?.activities ?? []), ...(result.activities ?? [])].map(a => a.activity_id))];
		const response = new ServiceResponse;
		response.success = true;
		response.statusCode = 200;
		response.payload = {
			message: 'Prompt answered',
			data: { reply: result.reply, blocked: result.blocked, request_id: result.requestId,
				// on every 200, so the client can send this reply back as a history turn (contract R6)
				signature: this.signer.sign(identity.userId, result.reply ?? '', shownIds),
				// Send these back with this reply as a history turn: a follow-up can then name an activity shown here.
				...(shownIds.length > 0 ? { activity_ids: shownIds } : {}),
				activities: result.activities ?? [], proposal: result.proposal ?? null,
				flagged: result.flagged ?? false, sources: result.sources ?? [] }
		};
		return { response };
	}

	/**
	 * Service function for <code>GET /api/v1/ai/me/quota</code>: the caller's two usage bars and any pause (FR-018). Uses no units. Never throws.
	 * @param {AIIdentity} identity - The verified caller.
	 * @returns {Promise<AIServiceResult>}
	 *
	 * @example <caption>Response (200)</caption>
	 * {
	 *   "success": true,
	 *   "statusCode": 200,
	 *   "payload": {
	 *     "message": "AI usage (OK)",
	 *     "data": {
	 *       "5h": { "used": 0, "limit": 200000, "resets_at": null },
	 *       "week": { "used": 120500, "limit": 1000000, "resets_at": "2026-12-27T17:00:00.000Z" },
	 *       "paused_until": null,
	 *       "enabled": true
	 *     }
	 *   }
	 * }
	 *
	 * @response
	 * - `200 OK` - Both bars, `paused_until` (ISO time or null) and `enabled` (false when the assistant is switched off for everyone or for this user)
	 * - `503 SERVICE_UNAVAILABLE` - The AI settings or the usage rows could not be read
	 */
	async quota(identity: AIIdentity): Promise<AIServiceResult> {
		const result = await this.gateway.quota(identity);
		if (result.statusCode !== 200 || !result.quota) {
			return { response: generate503Response(result.message) };
		}
		const response = new ServiceResponse;
		response.success = true;
		response.statusCode = 200;
		response.payload = { message: 'AI usage', data: result.quota };
		return { response };
	}
}
