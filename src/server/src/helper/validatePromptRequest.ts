import { PROMPT_LIMITS } from '../types/PromptRequest.ts';
import type { ActionResult, ConversationTurn, PromptRequest, RegistrationActionResult } from '../types/PromptRequest.ts';

const OUTCOMES = ['confirmed', 'pending_approval', 'waitlisted', 'failed'] as const;

/**
 * Why a request was refused, for the client's message (the details are for developers):
 * `stale_history` - an assistant turn's signature does not match (a reply from before a key change, or a client that
 * does not send the shown activity ids back): the conversation cannot continue and a new one must start;
 * `too_long` - a text is over its length limit; `invalid` - anything else.
 */
export type PromptRejection = 'stale_history' | 'too_long' | 'invalid';

export type PromptValidation =
	| { ok: true, value: PromptRequest }
	| { ok: false, details: string[], reason: PromptRejection };

function checkText(text: unknown, label: string, details: string[]): void {
	if (typeof text !== 'string') {
		details.push(`${label} must be a non-empty string`);
	} else if (text.trim().length === 0) {
		details.push(`${label} must not be empty`);
	} else if (text.length > PROMPT_LIMITS.maxMessageLength) {
		details.push(`${label} must be at most ${PROMPT_LIMITS.maxMessageLength} characters`);
	}
}

/** Checks the signature of one `assistant` history turn against its exact text and activity ids as sent (see HistorySigner). */
export type AssistantTurnVerifier = (text: string, signature: unknown, activityIds: string[]) => boolean;

const MAX_TURN_ACTIVITIES = 15;   // a proposal (5) and the cards (10) of one reply
const ACTIVITY_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

/**
 * Checks an untrusted request body. Returns the cleaned request, or a list of
 * human-readable problems (all of them, not just the first). Pure function: no Express.
 * `verifyAssistantTurn`: the controller always passes one, so every `assistant` turn must carry this
 * server's signature (contract R6); without it only the shape is checked (unit tests of the shape).
 */
export function validatePromptRequest(body: unknown, verifyAssistantTurn?: AssistantTurnVerifier): PromptValidation {
	const details: string[] = [];
	const input = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;

	if (input.message === undefined || input.message === null) {
		details.push('message is required');
	} else if (typeof input.message !== 'string') {
		details.push('message must be a string');
	} else {
		checkText(input.message, 'message', details);
	}

	const history: ConversationTurn[] = [];
	if (input.history !== undefined && input.history !== null) {
		if (!Array.isArray(input.history)) {
			details.push('history must be an array');
		} else if (input.history.length > PROMPT_LIMITS.maxHistoryTurns) {
			details.push(`history must have at most ${PROMPT_LIMITS.maxHistoryTurns} turns`);
		} else {
			input.history.forEach((turn: unknown, i: number) => {
				if (turn === null || typeof turn !== 'object' || Array.isArray(turn)) {
					details.push(`history[${i}] must be an object`);
					return;
				}
				const t = turn as Record<string, unknown>;
				if (t.role !== 'user' && t.role !== 'assistant') {
					details.push(`history[${i}].role must be "user" or "assistant"`);
				}
				checkText(t.text, `history[${i}].text`, details);
				let activityIds: string[] = [];
				if (t.activity_ids !== undefined && t.activity_ids !== null) {
					const ids = t.activity_ids;
					if (t.role !== 'assistant' || !Array.isArray(ids) || ids.length > MAX_TURN_ACTIVITIES
						|| !ids.every(id => typeof id === 'string' && ACTIVITY_ID.test(id))) {
						details.push(`history[${i}].activity_ids must be a list of at most ${MAX_TURN_ACTIVITIES} activity ids on an assistant turn`);
					} else {
						activityIds = ids as string[];
					}
				}
				// Verified on the text exactly as sent, before trimming, since that is the text that was signed.
				if (verifyAssistantTurn && t.role === 'assistant' && typeof t.text === 'string'
					&& !verifyAssistantTurn(t.text, t.signature, activityIds)) {
					details.push(`history[${i}].signature is invalid`);
				}
				if ((t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string') {
					history.push({ role: t.role, text: t.text.trim(), ...(activityIds.length > 0 ? { activityIds } : {}) });
				}
			});
		}
	}

	const actionResult = readActionResult(input.action_result, details);

	if (details.length > 0) {
		const reason: PromptRejection = details.some(d => d.endsWith('.signature is invalid')) ? 'stale_history'
			: details.every(d => / must be at most \d+ characters$/.test(d)) ? 'too_long' : 'invalid';
		return { ok: false, details, reason };
	}
	return { ok: true, value: { message: (input.message as string).trim(), history, ...(actionResult ? { actionResult } : {}) } };
}

function shortText(value: unknown, label: string, details: string[]): string | null {
	if (typeof value !== 'string' || value.trim() === '' || value.length > PROMPT_LIMITS.maxActionText) {
		details.push(`${label} must be text of 1 to ${PROMPT_LIMITS.maxActionText} characters`);
		return null;
	}
	return value.trim();
}

/** Optional `action_result`: what happened to the registrations the student just confirmed. */
function readActionResult(value: unknown, details: string[]): ActionResult | undefined {
	if (value === undefined || value === null) return undefined;
	const v = value as Record<string, unknown>;
	if (typeof value !== 'object' || Array.isArray(value) || v.kind !== 'registration') {
		details.push('action_result must be an object with kind "registration"');
		return undefined;
	}
	if (!Array.isArray(v.results) || v.results.length < 1 || v.results.length > PROMPT_LIMITS.maxActionResults) {
		details.push(`action_result.results must have 1 to ${PROMPT_LIMITS.maxActionResults} items`);
		return undefined;
	}
	const results: RegistrationActionResult[] = [];
	v.results.forEach((item: unknown, i: number) => {
		const r = (item !== null && typeof item === 'object' && !Array.isArray(item) ? item : {}) as Record<string, unknown>;
		const label = `action_result.results[${i}]`;
		const id = shortText(r.activity_id, `${label}.activity_id`, details);
		const title = shortText(r.title, `${label}.title`, details);
		if (!(OUTCOMES as readonly unknown[]).includes(r.outcome)) details.push(`${label}.outcome must be one of ${OUTCOMES.join(', ')}`);
		const reason = r.reason === undefined || r.reason === null ? undefined : shortText(r.reason, `${label}.reason`, details) ?? undefined;
		if (id && title && (OUTCOMES as readonly unknown[]).includes(r.outcome)) {
			results.push({ activity_id: id, title, outcome: r.outcome as RegistrationActionResult['outcome'], ...(reason ? { reason } : {}) });
		}
	});
	return { kind: 'registration', results };
}
