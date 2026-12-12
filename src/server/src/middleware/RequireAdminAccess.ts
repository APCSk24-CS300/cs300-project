import type { Request, Response, NextFunction, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import config from '../config/config.ts';
import type { AdminAccessStore } from '../repositories/AdminAccessRepository.ts';
import { fail } from '../helper/adminResponses.ts';

export interface AdminAccess {
	/** `405` with `Allow` for any other HTTP method (contract error shape). */
	method(methods: string[]): RequestHandler,
	/** Token, then account state, then the permission, for one operation. Reads the database on every request. */
	permission(code: string): RequestHandler[],
	/** Same checks, satisfied by any one of several permissions (read-only lookups shared by two features). */
	anyPermission(codes: string[]): RequestHandler[],
	/** Token and account state only, for routes whose permission depends on the request (imports, by resource). */
	authenticated: RequestHandler[],
	/** Whether the account holds a permission, read from the database now. */
	has(userId: string, code: string): Promise<boolean>,
	/** `415` unless the request has a JSON content type, only for the listed methods (the ones that carry a body). */
	json(methods: string[]): RequestHandler
}

function authenticate(req: Request, res: Response, next: NextFunction): void {
	const credentials = req.headers['authorization'];
	if (!credentials) return fail(res, 401, 'UNAUTHENTICATED', 'Sign in to continue');
	const parts = credentials.split(' ');
	if (parts[0] !== 'Bearer' || parts.length !== 2 || !parts[1]) {
		return fail(res, 401, 'UNAUTHENTICATED', 'Authorization must use the Bearer scheme');
	}
	try {
		const decoded = jwt.verify(parts[1], config.jwt.secret);
		if (typeof decoded !== 'object' || typeof decoded.sub !== 'string' || !decoded.sub.trim()) {
			throw new Error('Access token requires a user subject');
		}
		res.locals.user = decoded;
	} catch {
		return fail(res, 401, 'UNAUTHENTICATED', 'The session is invalid or has expired');
	}
	next();
}

/**
 * Admin access checks with the contract error shape (`ErrorResponse`), used by the `/api/v1/admin/*` routers of this
 * feature. Order: method (405) → token (401) → account (403 `ACCOUNT_DISABLED`, `PASSWORD_CHANGE_REQUIRED`) →
 * permission (403 `FORBIDDEN`). A lookup failure is `503`.
 *
 * Nothing is cached, so a role, status or permission change applies to the next request (UC-29 A10).
 * `ACCOUNT_DISABLED` applies to administration routes and sign-in only (spec KG-01).
 */
export function createRequireAdminAccess(store: AdminAccessStore): AdminAccess {
	const account = async (_req: Request, res: Response, next: NextFunction) => {
		const userId = String((res.locals.user as { sub: string }).sub);
		try {
			const state = await store.getAccountState(userId);
			if (!state.exists) return fail(res, 401, 'UNAUTHENTICATED', 'The session is invalid or has expired');
			if (!state.isActive) return fail(res, 403, 'ACCOUNT_DISABLED', 'This account is disabled');
			if (state.mustChangePassword) return fail(res, 403, 'PASSWORD_CHANGE_REQUIRED', 'Set a new password before continuing');
		} catch {
			console.error(`[ADMIN] ${new Date().toISOString()} user=${userId} kind=access_lookup_failed`);
			return fail(res, 503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable, please try again later');
		}
		next();
	};
	const authenticatedHandlers: RequestHandler[] = [authenticate, account];
	const requireAny = (codes: string[]): RequestHandler[] => [
		...authenticatedHandlers,
		async (_req: Request, res: Response, next: NextFunction) => {
			const userId = String((res.locals.user as { sub: string }).sub);
			try {
				let allowed = false;
				for (const code of codes) {
					if (await store.hasPermission(userId, code)) { allowed = true; break; }
				}
				if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
			} catch {
				console.error(`[ADMIN] ${new Date().toISOString()} user=${userId} kind=access_lookup_failed`);
				return fail(res, 503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable, please try again later');
			}
			next();
		}
	];

	return {
		method: (methods: string[]) => (req: Request, res: Response, next: NextFunction) => {
			if (!methods.includes(req.method)) {
				res.set('Allow', methods.join(','));
				return fail(res, 405, 'METHOD_NOT_ALLOWED', `${req.method} is not allowed here`);
			}
			next();
		},
		json: (methods: string[]) => (req: Request, res: Response, next: NextFunction) => {
			const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
			if (methods.includes(req.method) && type !== 'application/json') {
				return fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json');
			}
			next();
		},
		authenticated: authenticatedHandlers,
		has: (userId: string, code: string) => store.hasPermission(userId, code),
		permission: (code: string) => requireAny([code]),
		anyPermission: (codes: string[]) => requireAny(codes)
	};
}

/** The same access chain under a neutral name: the manager routes of `/api/v1/manager/*` use it (spec 007 T017). */
export const createRequireAccess = createRequireAdminAccess;
