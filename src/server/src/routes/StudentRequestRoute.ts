import { Router, json } from 'express';
import { fail, ok, withEtag } from '../helper/adminResponses.ts';
import { contentDisposition } from '../helper/fileSignature.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import { RequestError, requestUnavailable } from '../middleware/RequireRequestAccess.ts';
import type { StudentRequestReadService } from '../services/StudentRequestReadService.ts';
import { noRequestCache, requestResponseError } from './RequestFilingRoute.ts';
import type { StudentRequestMutationService } from '../services/StudentRequestMutationService.ts';
import { requestKey, requestVersion } from '../services/RequestInputs.ts';

export function createStudentRequestRoute(service: StudentRequestReadService | undefined, access: AdminAccess,
	mutations?: StudentRequestMutationService) {
	const router = Router();
	const student = access.permission('appeal.submit');
	router.get('/', noRequestCache, ...student, async (req, res) => {
		try {
			ok(res, await (service ?? requestUnavailable()).list(String(res.locals.user.sub), req.query));
		} catch (error) { requestResponseError(res, error); }
	});
	router.get<{ requestId: string; evidenceId: string }>('/:requestId/evidence/:evidenceId', noRequestCache, ...access.authenticated, async (req, res) => {
		try {
			const disposition = req.query.disposition ?? 'attachment';
			if (disposition !== 'inline' && disposition !== 'attachment' && disposition !== 'metadata') {
				throw new RequestError(400, 'VALIDATION_FAILED', 'Select a valid evidence disposition');
			}
			const rawRevision = req.query.revision;
			const revision = rawRevision === undefined ? undefined : Number(rawRevision);
			if (rawRevision !== undefined && (typeof rawRevision !== 'string' || !/^[1-9]\d{0,9}$/.test(rawRevision) ||
				revision! > 2147483647)) throw new RequestError(400, 'VALIDATION_FAILED', 'Select a valid evidence revision');
			const { requestId, evidenceId } = req.params;
			const file = await (service ?? requestUnavailable()).file(String(res.locals.user.sub), requestId, evidenceId,
				disposition !== 'metadata',revision);
			const { fileName, mimeType, sizeBytes } = file;
			if (disposition === 'metadata') return ok(res, { evidenceId, file: { fileName, mimeType, sizeBytes },
				availability: file.available ? 'available' : 'unavailable' });
			if (!file.payload) throw new RequestError(410, 'EVIDENCE_UNAVAILABLE', 'The evidence is unavailable');
			res.set({ 'Content-Type': mimeType, 'Content-Length': String(file.payload.length), 'X-Content-Type-Options': 'nosniff',
				'Content-Disposition': contentDisposition(fileName).replace(/^attachment/, disposition) });
			res.end(file.payload);
		} catch (error) { requestResponseError(res, error); }
	});
	const parse = json({ limit:'256kb' });
	for (const [endpoint,kind] of [['revisions','edit'],['replies','reply'],['withdrawal','withdraw']] as const) {
		router.post<{ requestId:string }>(`/:requestId/${endpoint}`,noRequestCache,...student,access.json(['POST']),
			(req,res,next) => parse(req,res,error => error ? fail(res,400,'VALIDATION_FAILED','Send a valid request body') : next()),
			async (req,res) => {
				try {
					const result = await (mutations ?? requestUnavailable()).mutate(String(res.locals.user.sub),req.params.requestId,
						requestKey(req),requestVersion(req),kind,req.body);
					withEtag(res,result.current.version);
					ok(res,result);
				} catch (error) { requestResponseError(res,error); }
			});
	}
	router.get<{ requestId: string }>('/:requestId', noRequestCache, ...student, async (req, res) => {
		try {
			const detail = await (service ?? requestUnavailable()).detail(String(res.locals.user.sub), req.params.requestId);
			withEtag(res, detail.request.version);
			ok(res, detail);
		} catch (error) { requestResponseError(res, error); }
	});
	return router;
}
