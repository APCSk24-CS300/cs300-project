import { Router } from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { TrainingSectionController } from '../controllers/TrainingSectionController.ts';
import { aiRetryError } from '../controllers/TrainingSectionController.ts';
import { fail } from '../helper/adminResponses.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import { ACTIVITY_MANAGE } from './ManagerActivitiesRoute.ts';

export const AI_MANAGER_TOOLS = 'ai.chat.manager_tools';
export const SUGGESTION_LIMIT = 5;            // per user per minute: each suggestion may cost 2 Gemini requests (spec 010 FR-007)
export const SUGGESTION_WINDOW_MS = 60_000;

/** The second permission of the suggestion route, read from the database on every request like the first. */
function requireAlso(access: AdminAccess, code: string): RequestHandler {
	return async (_req: Request, res: Response, next: NextFunction) => {
		const userId = String((res.locals.user as { sub: string }).sub);
		try {
			if (!await access.has(userId, code)) return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		} catch {
			return fail(res, 503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable, please try again later');
		}
		next();
	};
}

/** Fixed-window limiter per user that answers in the contract envelope (`RATE_LIMITED`, `retryAfterSeconds`). */
export function suggestionLimiter(limit = SUGGESTION_LIMIT, windowMs = SUGGESTION_WINDOW_MS, now: () => number = Date.now): RequestHandler {
	const windows = new Map<string, { start: number, count: number }>();
	return (_req, res, next) => {
		const key = String((res.locals.user as { sub?: string } | undefined)?.sub ?? 'unknown');
		const t = now();
		for (const [k, w] of windows) if (t - w.start >= windowMs) windows.delete(k);
		const w = windows.get(key);
		if (!w) { windows.set(key, { start: t, count: 1 }); return next(); }
		if (w.count < limit) { w.count++; return next(); }
		const retry = Math.max(1, Math.ceil((w.start + windowMs - t) / 1000));
		aiRetryError(res, 429, 'RATE_LIMITED', `Too many suggestion requests. Try again in ${retry} seconds.`, retry);
	};
}

/**
 * Training policy sections for the activity form, mounted at /api/v1/manager/training-sections (specs/010).
 * Check order: method, token, account, permission(s), content type, rate limit, controller.
 */
export function createManagerTrainingSectionsRoute(controller: TrainingSectionController, access: AdminAccess,
	limiter: RequestHandler = suggestionLimiter()): Router {
	const router: Router = Router();
	router.all('/',
		access.method([HTTPMethod.GET]), ...access.permission(ACTIVITY_MANAGE),
		(req: Request, res: Response) => controller.list(req, res));
	router.all('/suggestions',
		access.method([HTTPMethod.POST]), ...access.permission(ACTIVITY_MANAGE), requireAlso(access, AI_MANAGER_TOOLS),
		access.json([HTTPMethod.POST]), limiter,
		(req: Request, res: Response) => controller.suggest(req, res));
	return router;
}
