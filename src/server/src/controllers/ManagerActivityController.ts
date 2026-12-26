import { Function7Error } from '../services/Function7Access.ts';
import type { Request, Response } from 'express';
import type { ActivityResult, ManagerActivityService } from '../services/ManagerActivityService.ts';
import { fail, ok, paged, withEtag } from '../helper/adminResponses.ts';
import { guarded, readIfMatch } from './AdminUserController.ts';

const actorOf = (res: Response) => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });

/** An error with extra members (the latest activity, the allowed states, the counts), as the contract describes. */
function problem(res: Response, status: number, code: string, message: string, extra: Record<string, unknown> = {}): void {
	res.status(status).json({ success: false, code, message, ...extra });
}

/** If-Match is required on every write of an activity (428 when absent). Returns undefined after answering. */
function requireVersion(req: Request, res: Response): number | undefined {
	const version = readIfMatch(req, res);
	if (version === undefined) return undefined;
	if (version === null) {
		problem(res, 428, 'PRECONDITION_REQUIRED', 'Send the version you reviewed in the If-Match header');
		return undefined;
	}
	return version;
}

/** Sends the outcome with its contract status and code. `success` is the HTTP status of a good outcome. */
function send(res: Response, out: ActivityResult, success: number): void {
	switch (out.kind) {
		case 'ok': {
			withEtag(res, out.activity.version);
			if (success === 201) res.set('Location', `/api/v1/manager/activities/${encodeURIComponent(out.activity.activityId)}`);
			return ok(res, out.notifications ? { ...out.activity, notifications: out.notifications } : out.activity, success);
		}
		case 'invalid': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
		case 'forbidden': return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		case 'precondition_failed':
			withEtag(res, out.current.version);
			return problem(res, 412, 'PRECONDITION_FAILED', 'The activity was changed by someone else, review the latest values', { current: out.current });
		case 'not_publishable': return fail(res, 422, 'NOT_PUBLISHABLE', 'The activity cannot be published yet', out.errors);
		case 'invalid_transition': return problem(res, 409, 'INVALID_TRANSITION', `This activity is ${out.status}; it cannot move to that state`, { allowed: out.allowed });
		case 'closed': return fail(res, 409, 'ACTIVITY_CLOSED', `A ${out.status} activity can no longer be changed`);
		case 'session_in_use': return fail(res, 409, 'INVALID_STATE', 'A session that already has attendance cannot be removed');
		case 'scoring_semester_bound': return fail(res, 409, 'INVALID_STATE', 'The designated semester is locked by the published scoring policy');
		case 'eligibility_change_blocked':
			return problem(res, 409, 'ELIGIBILITY_CHANGE_BLOCKED', 'Faculty or enrollment-year eligibility cannot change while registrations exist', {
				activeRegistrationCount: out.activeRegistrationCount
			});
		case 'capacity_confirmation_required':
			return problem(res, 409, 'CAPACITY_CONFIRMATION_REQUIRED', 'This capacity is below the number of confirmed participants; confirm to move the excess', {
				confirmedCount: out.confirmedCount, excessCount: out.excessCount
			});
	}
}

/** HTTP handling for manager activities (UC-18), mounted at <code>/api/v1/manager/activities</code> (permission <code>activity.manage</code>). */
export class ManagerActivityController {
	private readonly service: ManagerActivityService;

	constructor(service: ManagerActivityService) {
		this.service = service;
	}

	history = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_history', async () => {
		const out = await this.service.history(String(req.params.activityId), req.query as Record<string, unknown>, actorOf(res));
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, paged(out.items, out.page, out.limit, out.total));
	});

	list = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_list', async () => {
		const out = await this.service.list(req.query as Record<string, unknown>, actorOf(res));
		if (out.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		ok(res, paged(out.items, out.page, out.limit, out.total));
	});

	get = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_get', async () => {
		const out = await this.service.get(String(req.params.activityId), actorOf(res));
		if (out.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
		withEtag(res, out.activity.version);
		ok(res, out.activity);
	});

	create = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_create', async () => {
		send(res, await this.service.create(req.body, actorOf(res)), 201);
	});

	update = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_update', async () => {
		const version = requireVersion(req, res);
		if (version === undefined) return;
		send(res, await this.service.update(String(req.params.activityId), req.body, version, actorOf(res)), 200);
	});

	publish = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_publish', async () => {
		const version = requireVersion(req, res);
		if (version === undefined) return;
		try {
			send(res, await this.service.publish(String(req.params.activityId), version, actorOf(res), req.body), 200);
		} catch (error) {
			if (error instanceof Function7Error) return fail(res, error.status, error.code, error.message);
			throw error;
		}
	});

	transition = (req: Request, res: Response): Promise<void> => guarded(res, 'activity_transition', async () => {
		const version = requireVersion(req, res);
		if (version === undefined) return;
		send(res, await this.service.transition(String(req.params.activityId), req.body, version, actorOf(res)), 200);
	});
}
