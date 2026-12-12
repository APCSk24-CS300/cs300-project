import { ok } from '../helper/adminResponses.ts';
import type { ParticipationReviewService } from '../services/ParticipationReviewService.ts';
import { activityParam, fields, function7Handler, invalid, pagination, searchParam } from './ManagerAttendanceController.ts';
import { Function7Error } from '../services/Function7Access.ts';
import type { ParticipationVerificationService } from '../services/ParticipationVerificationService.ts';
import { renderParticipationExport } from '../services/ParticipationExportService.ts';

export const confirmParticipationVersion = (verification: ParticipationVerificationService) => function7Handler(async (req, res, actor) => {
	const body = fields(req.body, ['confirmed']);
	if (body.confirmed !== true) throw new Function7Error(422, 'VALIDATION_FAILED', 'Explicit confirmation is required');
	ok(res, await verification.confirm(actor, activityParam(req.params.activityId), req.get('If-Match'), body.confirmed));
});

export class ParticipationReviewController {
	private readonly service: ParticipationReviewService;

	constructor(service: ParticipationReviewService) {
		this.service = service;
	}

	read = function7Handler(async (req, res, actor) => {
		const result = await this.service.read(actor, activityParam(req.params.activityId), pagination(req), searchParam(req));
		res.set('ETag', `"${result.revision}"`);
		ok(res, result);
	});

	proposal = function7Handler(async (req, res, actor) => {
		const { data, revision } = await this.service.proposal(actor, activityParam(req.params.activityId), pagination(req));
		res.set('ETag', `"${revision}"`);
		ok(res, data);
	});

	versions = function7Handler(async (req, res, actor) => {
		ok(res, await this.service.versions(actor, activityParam(req.params.activityId), pagination(req)));
	});

	exportLatest = function7Handler(async (req, res, actor) => {
		const language = req.query.language ?? 'vi';
		if (Object.keys(req.query).some(key => key !== 'language') || (language !== 'vi' && language !== 'en')) {
			return invalid('Use only the optional language selector vi or en');
		}
		const stored = await this.service.latestForExport(actor, activityParam(req.params.activityId));
		const { bytes, filename } = await renderParticipationExport(stored, language);
		res.set({ 'Content-Type': 'application/pdf', 'Content-Language': language,
			'Content-Disposition': `attachment; filename="${filename}"`, 'X-Content-Type-Options': 'nosniff' });
		res.status(200).send(bytes);
	});

	version = function7Handler(async (req, res, actor) => {
		const param = req.params.version;
		if (typeof param !== 'string' || !/^[1-9][0-9]{0,9}$/.test(param) || Number(param) > 2_147_483_647) {
			return invalid('Invalid Participation List version');
		}
		ok(res, await this.service.version(actor, activityParam(req.params.activityId), Number(param), pagination(req)));
	});
}
