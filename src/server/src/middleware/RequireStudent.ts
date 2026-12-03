import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { IdentityStore } from '../repositories/IdentityRepository.ts';
import { fail } from '../helper/adminResponses.ts';

/** Allows only accounts with an active Student role after access-token validation. */
export function createRequireStudent(store: IdentityStore): RequestHandler {
	return async (_req: Request, res: Response, next: NextFunction) => {
		const userId = (res.locals.user as { sub?: unknown } | undefined)?.sub;
		if (typeof userId !== 'string' || userId.trim() === '') {
			return fail(res, 401, 'UNAUTHENTICATED', 'Authentication is required');
		}

		try {
			const roles = await store.getRoles(userId);
			if (!roles.includes('student')) {
				return fail(res, 403, 'FORBIDDEN', 'Only Students can access this resource');
			}
		} catch (error) {
			console.error(`[AUTH] ${new Date().toISOString()} user=${userId} kind=student_role_lookup_failed`, error);
			return fail(res, 503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable, please try again later');
		}

		next();
	};
}
