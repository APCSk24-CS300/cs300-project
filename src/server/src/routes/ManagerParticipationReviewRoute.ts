import { Router } from 'express';
import { confirmParticipationVersion, type ParticipationReviewController } from '../controllers/ParticipationReviewController.ts';
import { badFunction7Json, parseFunction7Json, privateFunction7Response } from './ManagerAttendanceRoute.ts';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { ParticipationVerificationService } from '../services/ParticipationVerificationService.ts';
import type { ActivityPolicyPublisher } from '../services/ActivityPolicyPublisher.ts';
import { activityParam, fields, function7Handler, invalid } from '../controllers/ManagerAttendanceController.ts';
import { ok } from '../helper/adminResponses.ts';

const text = (value:unknown) => typeof value === 'string' && value.trim() && value.length <= 200 ? value.trim() : invalid();
const numericId = (value:unknown, max:bigint) => typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) &&
	BigInt(value) <= max ? value : invalid('Invalid numeric identifier');

export function createManagerParticipationReviewRoute(controller: ParticipationReviewController, access: AdminAccess,
	verification?: ParticipationVerificationService, publication?: ActivityPolicyPublisher): Router {
	const router = Router();
	const guard = [privateFunction7Response, access.method(['GET']), ...access.permission('attendance.record')];
	const activity = '/attendance-result/activities/:activityId';
	if (verification) router.post(activity + '/versions', privateFunction7Response, ...access.permission('attendance.record'),
		access.json(['POST']), parseFunction7Json, confirmParticipationVersion(verification), badFunction7Json);
	if (publication) router.post('/activities/:activityId/training-policy', privateFunction7Response, ...access.permission('activity.manage'),
		access.json(['POST']), parseFunction7Json, function7Handler(async (req,res,actor) => {
			const body = fields(req.body,['semesterId','policyKey','interpretationRevision','mode','ruleKey',
				'policyVersionId','criterionId','publicationRef','reason']);
			const input = { actor,activityId:activityParam(req.params.activityId),semesterId:numericId(body.semesterId,2147483647n),
				policyKey:text(body.policyKey),interpretationRevision:text(body.interpretationRevision),
				publicationRef:text(body.publicationRef),reason:text(body.reason) };
			if (body.mode === 'required_numeric_base') {
				await publication.publish({ ...input,mode:body.mode,ruleKey:text(body.ruleKey),
					policyVersionId:numericId(body.policyVersionId,9223372036854775807n),criterionId:numericId(body.criterionId,9223372036854775807n) });
			} else if ((body.mode === 'participation_only' || body.mode === 'outcome_deferred') &&
				[body.ruleKey,body.policyVersionId,body.criterionId].every(value => value === undefined)) {
				await publication.publish({ ...input,mode:body.mode });
			} else return invalid('Choose an approved scoring mode and its required fields');
			ok(res,{ activityId:input.activityId,publicationRef:input.publicationRef });
		}), badFunction7Json);
	router.all('/activities/:activityId/participation-review', ...guard, controller.read);
	router.all(activity + '/proposal', ...guard, controller.proposal);
	router.all(activity + '/versions', ...guard, controller.versions);
	router.all(activity + '/versions/:version', ...guard, controller.version);
	router.all(activity + '/export', ...guard, controller.exportLatest);
	return router;
}
