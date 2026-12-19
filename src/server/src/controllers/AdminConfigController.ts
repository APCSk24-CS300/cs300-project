import type { Request, Response } from 'express';
import type { AdminConfigService } from '../services/AdminConfigService.ts';
import { fail, ok, withEtag } from '../helper/adminResponses.ts';
import type { ChangeContext } from '../types/AdminUser.ts';
import { guarded, readIfMatch } from './AdminUserController.ts';

const actorOf = (res: Response): ChangeContext => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });

function includeInactive(req: Request, res: Response): boolean | undefined {
	const raw = req.query.includeInactive;
	if (raw === undefined) return false;
	if (raw !== 'true' && raw !== 'false') {
		fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'includeInactive', code: 'INVALID_TYPE', message: 'Use true or false' }]);
		return undefined;
	}
	return raw === 'true';
}

/** Sends a failed store or validation outcome with the contract status and code; returns true when it did. */
function sendProblem(res: Response, kind: string, out: Record<string, unknown>, label: string): boolean {
	switch (kind) {
		case 'invalid': fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors as never); return true;
		case 'not_found': fail(res, 404, 'NOT_FOUND', `This ${label} does not exist`); return true;
		case 'duplicate': fail(res, 409, 'DUPLICATE_VALUE', `A ${label} with this ${label === 'criterion' ? 'code' : 'name'} already exists`, [{ field: label === 'criterion' ? 'code' : 'name', code: 'DUPLICATE_VALUE', message: 'Already used' }]); return true;
		case 'precondition_failed': {
			const current = out.current as { version: number };
			withEtag(res, current.version);
			res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: `The ${label} was changed by someone else, review the latest values`, current });
			return true;
		}
		case 'in_use': fail(res, 409, 'CATEGORY_IN_USE', `Activities use this category (${String(out.activityCount)}), so it cannot be removed`); return true;
		case 'unknown_semester': fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'semesterId', code: 'UNKNOWN_SEMESTER', message: 'This semester does not exist' }]); return true;
		case 'invalid_state': fail(res, 409, 'INVALID_STATE', String(out.message)); return true;
		default: return false;
	}
}

/**
 * HTTP handling for configuration (UC-30), mounted at <code>/api/v1/admin/activity-categories</code> and
 * <code>/api/v1/admin/score-criteria</code> (permission <code>criteria.manage</code>). Single-resource responses carry
 * <code>ETag</code>; writes honour <code>If-Match</code>. Nothing is ever deleted: DELETE deactivates.
 */
export class AdminConfigController {
	private readonly service: AdminConfigService;

	constructor(service: AdminConfigService) {
		this.service = service;
	}

	listCategories = (req: Request, res: Response): Promise<void> => guarded(res, 'category_list', async () => {
		const inactive = includeInactive(req, res);
		if (inactive === undefined) return;
		ok(res, await this.service.listCategories(inactive));
	});

	createCategory = (req: Request, res: Response): Promise<void> => guarded(res, 'category_create', async () => {
		const out = await this.service.createCategory(req.body, actorOf(res));
		if (out.kind === 'ok') { withEtag(res, out.category.version); res.set('Location', `/api/v1/admin/activity-categories/${out.category.id}`); return ok(res, out.category, 201); }
		sendProblem(res, out.kind, out as never, 'category');
	});

	updateCategory = (req: Request, res: Response): Promise<void> => guarded(res, 'category_update', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		const out = await this.service.updateCategory(String(req.params.categoryId), req.body, version, actorOf(res));
		if (out.kind === 'ok') { withEtag(res, out.category.version); return ok(res, out.category); }
		sendProblem(res, out.kind, out as never, 'category');
	});

	deactivateCategory = (req: Request, res: Response): Promise<void> => guarded(res, 'category_deactivate', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		const out = await this.service.deactivateCategory(String(req.params.categoryId), version, actorOf(res));
		if (out.kind === 'ok') { withEtag(res, out.category.version); return void res.status(200).json({ success: true, message: 'Category deactivated' }); }
		sendProblem(res, out.kind, out as never, 'category');
	});

	listCriteria = (req: Request, res: Response): Promise<void> => guarded(res, 'criteria_list', async () => {
		const inactive = includeInactive(req, res);
		if (inactive === undefined) return;
		const semester = typeof req.query.semesterId === 'string' && req.query.semesterId.trim() ? req.query.semesterId.trim() : null;
		ok(res, await this.service.listCriteria(inactive, semester));
	});

	getCriterion = (req: Request, res: Response): Promise<void> => guarded(res, 'criterion_get', async () => {
		const criterion = await this.service.getCriterion(String(req.params.criteriaId));
		if (!criterion) return fail(res, 404, 'NOT_FOUND', 'This criterion does not exist');
		withEtag(res, criterion.version);
		ok(res, criterion);
	});

	createCriterion = (req: Request, res: Response): Promise<void> => guarded(res, 'criterion_create', async () => {
		const out = await this.service.createCriterion(req.body, actorOf(res));
		if (out.kind === 'ok') { withEtag(res, out.criterion.version); res.set('Location', `/api/v1/admin/score-criteria/${out.criterion.id}`); return ok(res, out.criterion, 201); }
		sendProblem(res, out.kind, out as never, 'criterion');
	});

	updateCriterion = (req: Request, res: Response): Promise<void> => guarded(res, 'criterion_update', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		const out = await this.service.updateCriterion(String(req.params.criteriaId), req.body, version, actorOf(res));
		if (out.kind === 'ok') { withEtag(res, out.criterion.version); return ok(res, out.criterion); }
		sendProblem(res, out.kind, out as never, 'criterion');
	});

	deactivateCriterion = (req: Request, res: Response): Promise<void> => guarded(res, 'criterion_deactivate', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		const out = await this.service.deactivateCriterion(String(req.params.criteriaId), version, actorOf(res));
		if (out.kind === 'ok') { withEtag(res, out.criterion.version); return void res.status(200).json({ success: true, message: 'Criterion deactivated' }); }
		sendProblem(res, out.kind, out as never, 'criterion');
	});

	listPolicyVersions = (req: Request, res: Response): Promise<void> => guarded(res, 'policy_list', async () => {
		const versions = await this.service.listPolicyVersions(String(req.params.criteriaId));
		if (!versions) return fail(res, 404, 'NOT_FOUND', 'This criterion does not exist');
		ok(res, versions);
	});

	createPolicyVersion = (req: Request, res: Response): Promise<void> => guarded(res, 'policy_create', async () => {
		const out = await this.service.createPolicyVersion(String(req.params.criteriaId), req.body, actorOf(res));
		if (out.kind === 'ok') { withEtag(res, out.version.version); return ok(res, out.version, 201); }
		if (out.kind === 'duplicate') {
			return out.used
				? fail(res, 409, 'POLICY_VERSION_IMMUTABLE', 'A version with this time is already used by awards and cannot be changed')
				: fail(res, 409, 'DUPLICATE_VALUE', 'A version for this criterion, semester and time already exists', [{ field: 'activationAt', code: 'DUPLICATE_VALUE', message: 'Already used' }]);
		}
		sendProblem(res, out.kind, out as never, 'criterion');
	});

	activatePolicyVersion = (req: Request, res: Response): Promise<void> => guarded(res, 'policy_activate', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		const out = await this.service.activatePolicyVersion(String(req.params.criteriaId), String(req.params.versionId), req.body, version, actorOf(res));
		if (out.kind === 'ok') { withEtag(res, out.version.version); return ok(res, out.version); }
		if (out.kind === 'precondition_failed') {
			withEtag(res, out.current.version);
			return void res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: 'The version was changed by someone else, review it again', current: out.current });
		}
		sendProblem(res, out.kind, out as never, 'version');
	});

	previewPolicyVersion = (req: Request, res: Response): Promise<void> => guarded(res, 'policy_preview', async () => {
		const preview = await this.service.previewPolicyVersion(String(req.params.criteriaId), String(req.params.versionId));
		if (!preview) return fail(res, 404, 'NOT_FOUND', 'This version does not exist');
		ok(res, preview);
	});
}
