import { json, Router } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import { requestUnavailable } from '../middleware/RequireRequestAccess.ts';
import { ok } from '../helper/adminResponses.ts';
import type { FacultyAuthorityPublisher } from '../services/FacultyAuthorityPublisher.ts';
import type { SemesterPolicyPublisher } from '../services/SemesterPolicyPublisher.ts';
import { invalidRequest, requestBody, requestSemester, requestText } from '../services/RequestInputs.ts';
import { noRequestCache, requestResponseError } from './RequestFilingRoute.ts';

export type TrainingAdministration = { faculty: FacultyAuthorityPublisher; policy: SemesterPolicyPublisher };

export function createAdminTrainingAuthorityRoute(access: AdminAccess, administration?: TrainingAdministration) {
	const router = Router();
	const guard = [noRequestCache, ...access.authenticated, access.json(['POST','PUT']), json({ limit:'16kb' })];
	const revision = (value: unknown) => typeof value === 'number' && Number.isInteger(value) &&
		value >= 0 && value < 2147483647 ? value : invalidRequest('Supply the current revision');
	router.get('/manager-faculties/:manager/:faculty',noRequestCache,...access.authenticated,async (req,res) => {
		try {
			ok(res,await (administration ?? requestUnavailable()).faculty.managerAssignmentStatus(String(res.locals.user.sub),
				requestText(req.params.manager,128),requestText(req.params.faculty,128)));
		} catch (error) { requestResponseError(res,error); }
	});
	router.get('/semesters/:semester/roster/:student',noRequestCache,...access.authenticated,async (req,res) => {
		try {
			ok(res,await (administration ?? requestUnavailable()).faculty.semesterFactStatus(String(res.locals.user.sub),
				Number(requestSemester(req.params.semester)),requestText(req.params.student,128)));
		} catch (error) { requestResponseError(res,error); }
	});
	router.put('/manager-faculties/:manager/:faculty', ...guard, async (req,res) => {
		try {
			const { action, reason, expectedRevision } = requestBody(req.body,['action','reason','expectedRevision']);
			if (action !== 'grant' && action !== 'revoke') return invalidRequest('Select grant or revoke');
			ok(res,await (administration ?? requestUnavailable()).faculty.managerAssignment({
				actor:String(res.locals.user.sub), manager:requestText(req.params.manager,128), faculty:requestText(req.params.faculty,128),
				revoke:action === 'revoke', reason:requestText(reason,500), expectedRevision:revision(expectedRevision),
				source:'system-administration',
			}));
		} catch (error) { requestResponseError(res,error); }
	});
	router.post('/semesters/:semester/roster', ...guard, async (req,res) => {
		try {
			const { student, reason } = requestBody(req.body,['student','reason']);
			ok(res,await (administration ?? requestUnavailable()).faculty.certifyCurrentRoster({
				actor:String(res.locals.user.sub), semester:Number(requestSemester(req.params.semester)),
				student:student === undefined ? undefined : requestText(student,128),
				reason:requestText(reason,500), source:'system-administration:student-profile',
			}));
		} catch (error) { requestResponseError(res,error); }
	});
	router.put('/semesters/:semester/roster/:student', ...guard, async (req,res) => {
		try {
			const { faculty, reason, source, expectedRevision } = requestBody(req.body,['faculty','reason','source','expectedRevision']);
			ok(res,await (administration ?? requestUnavailable()).faculty.correctCertifiedFact({
				actor:String(res.locals.user.sub), student:requestText(req.params.student,128), semester:Number(requestSemester(req.params.semester)),
				faculty:faculty === null ? null : requestText(faculty,128), reason:requestText(reason,500),
				source:requestText(source,500), expectedRevision:revision(expectedRevision),
			}));
		} catch (error) { requestResponseError(res,error); }
	});
	router.post('/semesters/:semester/policy', ...guard, async (req,res) => {
		try {
			const { reason, publicationRef } = requestBody(req.body,['reason','publicationRef']);
			ok(res,await (administration ?? requestUnavailable()).policy.publish({
				actor:String(res.locals.user.sub), semesterId:requestSemester(req.params.semester),
				reason:requestText(reason,500), publicationRef:requestText(publicationRef,500),
			}));
		} catch (error) { requestResponseError(res,error); }
	});
	return router;
}
