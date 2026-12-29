import { Router, json, type Request, type Response } from 'express';
import { fail, ok, withEtag } from '../helper/adminResponses.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import { requestUnavailable } from '../middleware/RequireRequestAccess.ts';
import type { FacultyAppealWindowService } from '../services/FacultyAppealWindowService.ts';
import type { RequestReviewService, RequestDecisionService } from '../services/RequestReviewService.ts';
import { requestKey, requestVersion } from '../services/RequestInputs.ts';
import { noRequestCache, requestResponseError } from './RequestFilingRoute.ts';

export type RequestStaff = {
	review?: RequestReviewService; decisions?: RequestDecisionService; windows?: FacultyAppealWindowService;
};

type Params = { requestId:string; facultyId:string; semesterId:string };
const parse = json({ limit:'256kb' });
const actor = (res: Response) => String(res.locals.user.sub);
const protect = (run: (req: Request<Params>, res: Response) => Promise<unknown>) =>
	async (req: Request<Params>, res: Response) => {
		try { await run(req,res); } catch (error) { requestResponseError(res,error); }
	};

export function createRequestStaffRoutes(access: AdminAccess, staff?: RequestStaff) {
	const review = Router();
	const windows = Router();
	const manager = access.permission('appeal.review');
	const signedIn = access.authenticated;
	const body = (method: string) => [access.json([method]),
		(req: Request, res: Response, next: (error?:unknown) => void) => parse(req,res,
			error => error ? fail(res,400,'VALIDATION_FAILED','Send a valid request body') : next())];

	review.get<Params>('/',noRequestCache,...manager,protect(async (req,res) =>
		ok(res,await (staff?.review ?? requestUnavailable()).queue(actor(res),req.query.cursor))));
	review.get<Params>('/:requestId/review-context',noRequestCache,...manager,protect(async (req,res) => {
		const result = await (staff?.review ?? requestUnavailable()).context(actor(res),req.params.requestId,req.query.view);
		withEtag(res,result.requestVersion);
		ok(res,result);
	}));
	review.post<Params>('/:requestId/review-context',noRequestCache,...manager,...body('POST'),protect(async (req,res) => {
		ok(res,await (staff?.review ?? requestUnavailable()).previewProof(actor(res),req.params.requestId,requestVersion(req),req.body));
	}));
	review.post<Params>('/:requestId/open',noRequestCache,...manager,...body('POST'),protect(async (req,res) => {
		const result = await (staff?.decisions ?? requestUnavailable()).open(actor(res),req.params.requestId,
			requestKey(req),requestVersion(req),req.body);
		withEtag(res,result.receipt.current.version);
		ok(res,result);
	}));
	review.post<Params>('/:requestId/actions',noRequestCache,...manager,...body('POST'),protect(async (req,res) => {
		const result = await (staff?.decisions ?? requestUnavailable()).act(actor(res),req.params.requestId,
			requestKey(req),requestVersion(req),req.body);
		withEtag(res,result.current.version);
		ok(res,result);
	}));

	windows.get<Params>('/',noRequestCache,...signedIn,protect(async (_req,res) =>
		ok(res,await (staff?.windows ?? requestUnavailable()).options(actor(res)))));
	windows.get<Params>('/:facultyId/:semesterId',noRequestCache,...signedIn,protect(async (req,res) =>
		ok(res,await (staff?.windows ?? requestUnavailable()).get(actor(res),req.params.facultyId,req.params.semesterId))));
	windows.put<Params>('/:facultyId/:semesterId',noRequestCache,...signedIn,...body('PUT'),protect(async (req,res) =>
		ok(res,await (staff?.windows ?? requestUnavailable()).save(actor(res),req.params.facultyId,req.params.semesterId,requestKey(req),req.body))));

	return { review, windows };
}
