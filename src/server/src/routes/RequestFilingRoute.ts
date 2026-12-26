import { Router, json, type Request, type Response, type NextFunction } from 'express';
import { fail, ok, withEtag } from '../helper/adminResponses.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import { RequestError, requestUnavailable } from '../middleware/RequireRequestAccess.ts';
import { RecognitionInputError, type RecognitionFilingService } from '../services/RecognitionFilingService.ts';
import type { AppealFilingService } from '../services/AppealFilingService.ts';

export function requestResponseError(res: Response, error: unknown) {
	const constraint = (error as { constraint?: string } | null)?.constraint;
	if (constraint === 'p1_activity_closed' || constraint === 'd2b_score_final') {
		return fail(res,409,'INVALID_STATE','The scoring outcome is final');
	}
	if (!(error instanceof RequestError)) return fail(res, 500, 'INTERNAL_ERROR', 'The request operation failed');
	const fields = error instanceof RecognitionInputError ? [{ field: error.field, code: error.code, message: error.message }] : undefined;
	return fail(res, error.status, error.code, error.message, fields);
}

export function noRequestCache(_req: Request, res: Response, next: NextFunction) {
	res.set('Cache-Control', 'private, no-store');
	next();
}

export function createRequestFilingRoute(service: RecognitionFilingService | undefined, access: AdminAccess, appeals?: AppealFilingService) {
	const router = Router();
	const student = access.permission('appeal.submit');
	const parseJson = json({ limit: '256kb' });
	router.get('/filing-options', noRequestCache, ...student, async (req, res) => {
		try {
			const actor = String(res.locals.user.sub);
			const { type } = req.query;
			ok(res, type === 'activity_score_appeal' || type === 'non_activity_score_appeal'
				? await (appeals ?? requestUnavailable()).options(actor, type, req.query)
				: await (service ?? requestUnavailable()).options(actor, req.query));
		} catch (error) { requestResponseError(res, error); }
	});
	router.post('/', noRequestCache, ...student, access.json(['POST']), (req, res, next) => {
		parseJson(req, res, error => {
			if (error) return fail(res, 400, 'VALIDATION_FAILED', 'Send a valid request body');
			next();
		});
	}, async (req, res) => {
		try {
			if (!service && !appeals) requestUnavailable();
			const key = req.get('Idempotency-Key');
			if (!key?.trim()) throw new RequestError(428, 'PRECONDITION_REQUIRED', 'Supply an idempotency key');
			const actor = String(res.locals.user.sub);
			const type = req.body?.type;
			const result = type === 'activity_score_appeal' || type === 'non_activity_score_appeal'
				? await (appeals ?? requestUnavailable()).submit(actor,key,type,req.body)
				: await (service ?? requestUnavailable()).submit(actor,key,req.body);
			res.set('Location', `/api/v1/requests/${result.original.requestId}`);
			withEtag(res, result.current.version);
			ok(res, result, 201);
		} catch (error) { requestResponseError(res, error); }
	});
	return router;
}
