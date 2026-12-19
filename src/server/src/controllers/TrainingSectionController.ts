import type { Request, Response } from 'express';
import type { TrainingSectionStore } from '../repositories/TrainingSectionRepository.ts';
import type { SectionSuggester } from '../ai/suggest/SectionSuggester.ts';
import type { AIIdentity } from '../types/AIIdentity.ts';
import type { FieldError } from '../types/ManagerActivity.ts';
import { fail, ok } from '../helper/adminResponses.ts';

export const MIN_DESCRIPTION = 20;
export const MAX_DESCRIPTION = 5000;
export const MAX_TITLE = 200;

/** Checks the suggestion body (openapi `TrainingSectionSuggestionRequest`). Unknown keys are ignored. */
export function validateSuggestionRequest(body: unknown): { ok: true, value: { title: string | null, description: string } } | { ok: false, errors: FieldError[] } {
	const input = typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : {};
	const errors: FieldError[] = [];
	const title = input.title;
	if (title !== undefined && title !== null && typeof title !== 'string') errors.push({ field: 'title', code: 'INVALID_VALUE', message: 'The title must be text' });
	else if (typeof title === 'string' && title.trim().length > MAX_TITLE) errors.push({ field: 'title', code: 'INVALID_RANGE', message: `Use at most ${MAX_TITLE} characters` });
	const description = input.description;
	if (typeof description !== 'string' || description.trim() === '') errors.push({ field: 'description', code: 'REQUIRED', message: 'Type the activity description first' });
	else if (description.trim().length < MIN_DESCRIPTION) errors.push({ field: 'description', code: 'INVALID_RANGE', message: `Write at least ${MIN_DESCRIPTION} characters so the AI has something to match` });
	else if (description.trim().length > MAX_DESCRIPTION) errors.push({ field: 'description', code: 'INVALID_RANGE', message: `Use at most ${MAX_DESCRIPTION} characters` });
	if (errors.length > 0) return { ok: false, errors };
	return { ok: true, value: { title: typeof title === 'string' && title.trim() ? title.trim() : null, description: (description as string).trim() } };
}

/** Sends an AI error with `retryAfterSeconds` and the matching Retry-After header (openapi `AiRetryErrorResponse`). */
export function aiRetryError(res: Response, status: 429 | 503, code: string, message: string, retryAfterSeconds?: number): void {
	if (retryAfterSeconds !== undefined) res.set('Retry-After', String(retryAfterSeconds));
	res.status(status).json({ success: false, code, message, ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) });
}

/** HTTP handling for /api/v1/manager/training-sections (specs/010). */
export class TrainingSectionController {
	private readonly store: TrainingSectionStore;
	private readonly suggester: SectionSuggester;

	constructor(store: TrainingSectionStore, suggester: SectionSuggester) {
		this.store = store;
		this.suggester = suggester;
	}

	list = async (_req: Request, res: Response): Promise<void> => {
		try {
			ok(res, await this.store.listCurrent());
		} catch {
			console.error(`[MANAGER] ${new Date().toISOString()} kind=training_sections_failed`);
			fail(res, 503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable, please try again later');
		}
	};

	suggest = async (req: Request, res: Response): Promise<void> => {
		const checked = validateSuggestionRequest(req.body);
		if (!checked.ok) return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', checked.errors);
		// Only the verified account is used: the route checked the token, the account and both permissions.
		const identity: AIIdentity = { userId: String((res.locals.user as { sub: string }).sub), roles: ['manager'], facultyId: null };
		const out = await this.suggester.suggest(identity, checked.value);
		switch (out.kind) {
			case 'ok':
				return ok(res, { requestId: out.requestId, status: out.status, grounded: out.grounded, suggestions: out.suggestions, notice: out.notice });
			case 'quota':
				return aiRetryError(res, 429, 'AI_QUOTA_EXCEEDED', `The AI is busy (free quota used up). Try again in ${out.retryAfterSeconds} seconds.`, out.retryAfterSeconds);
			case 'unavailable':
				return aiRetryError(res, 503, 'AI_UNAVAILABLE', 'AI suggestions are temporarily unavailable. You can still choose a section from the list.', out.retryAfterSeconds ?? undefined);
		}
	};
}

