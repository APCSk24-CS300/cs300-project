import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AIController } from '../controllers/AIController.ts';
import ValidatorMiddleware from '../middleware/ValidatorMiddleware.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import { generate413Response } from '../helper/generate413Response.ts';

/** contracts/ai-chat-api.md, shared checks: the chat body is at most 16 KB. */
export const AI_MAX_BODY_BYTES = 16 * 1024;

/**
 * 413 for a chat body over the limit. The app-wide JSON parser (256 KB, for rich documents) has already
 * read the body, so this uses Content-Length, or the size of the parsed body when the header is missing.
 */
export function limitBodySize(maxBytes: number): RequestHandler {
	return (req, res, next) => {
		const header = Number(req.headers['content-length']);
		const size = Number.isFinite(header) && header >= 0
			? header
			: Buffer.byteLength(JSON.stringify(req.body ?? null), 'utf8');
		if (size > maxBytes) {
			const response = generate413Response(`Request body must be at most ${maxBytes / 1024} KB`);
			return void res.status(response.statusCode).json(response.get());
		}
		next();
	};
}

export interface AIRouteMiddleware {
	ipLimit?: RequestHandler,                                    // per client address (design 7.5 layer A)
	inFlight?: RequestHandler,                                   // one question in flight per user (contract step 2)
	rateLimit: RequestHandler,                                   // per user, after the token check
	loadIdentity: RequestHandler,                                // fills res.locals.identity
	requirePermission: (permissionCode: string) => RequestHandler
}

/**
 * Routes of the AI assistant, mounted at /api/ai. `/prompt` is the phase 1 path, kept as
 * an alias of `/chat` until the client has moved (specs/003 contracts/ai-chat-api.md).
 * Check order: method, token, identity, permission, content type, per-IP limit, rate limit, body size, one in flight,
 * controller (contracts/ai-chat-api.md shared checks and steps 1 and 2; the rate limit stays before the body size as in 002).
 */
export function createAIRoute(controller: AIController, mw: AIRouteMiddleware): Router {
	const router: Router = Router();

	router.all(['/chat', '/prompt'],
		ValidatorMiddleware.validateMethod([HTTPMethod.POST]),
		ValidatorMiddleware.validateAccessToken,
		mw.loadIdentity,
		mw.requirePermission('ai.chat'),
		ValidatorMiddleware.validateContentType,
		...(mw.ipLimit ? [mw.ipLimit] : []),
		mw.rateLimit,
		limitBodySize(AI_MAX_BODY_BYTES),
		...(mw.inFlight ? [mw.inFlight] : []),
		controller.prompt
	);

	// Usage bars and pause (FR-018): reads only, uses no units, so no rate limit or body checks.
	router.all('/me/quota',
		ValidatorMiddleware.validateMethod([HTTPMethod.GET]),
		ValidatorMiddleware.validateAccessToken,
		mw.loadIdentity,
		mw.requirePermission('ai.chat'),
		controller.quota
	);

	return router;
}
