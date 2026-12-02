import type { Request, Response } from 'express';
import type { AdminUserService, UserOutcome } from '../services/AdminUserService.ts';
import { fail, ok, paged, parseIfMatch, withEtag } from '../helper/adminResponses.ts';
import type { ChangeContext } from '../types/AdminUser.ts';
import { refuse, unknownPermissionErrors } from '../helper/permissionResponses.ts';

const actorOf = (res: Response): ChangeContext => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });

/** Reads <code>If-Match</code>: a version, null when absent, or sends 400 and returns <code>undefined</code> when it cannot match. */
export function readIfMatch(req: Request, res: Response): number | null | undefined {
	const version = parseIfMatch(req.headers['if-match']);
	if (version === 'invalid') {
		fail(res, 400, 'VALIDATION_FAILED', 'If-Match must be the ETag of the version you reviewed', [{ field: 'If-Match', code: 'INVALID_FORMAT', message: 'Use the quoted version from the ETag header' }]);
		return undefined;
	}
	return version;
}

/** Turns a thrown store error (database down) into 503 and logs the user and kind, never the body. */
export async function guarded(res: Response, kind: string, work: () => Promise<void>): Promise<void> {
	try {
		await work();
	} catch (err) {
		const sub = (res.locals.user as { sub?: unknown } | undefined)?.sub;
		console.error(`[ADMIN] ${new Date().toISOString()} user=${String(sub)} kind=${kind}_failed`, err);
		fail(res, 503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable, please try again later');
	}
}

function send(res: Response, outcome: UserOutcome, successStatus: number, location?: (id: string) => string): void {
	switch (outcome.kind) {
		case 'ok':
			withEtag(res, outcome.user.version);
			if (location) res.set('Location', location(outcome.user.id));
			return ok(res, outcome.user, successStatus);
		case 'invalid':
			return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', outcome.errors);
		case 'policy_violation':
			return fail(res, 400, 'ROLE_POLICY_VIOLATION', outcome.message);
		case 'unknown_faculty':
			return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'facultyId', code: 'UNKNOWN_FACULTY', message: 'Choose one of the listed faculties' }]);
		case 'not_found':
			return fail(res, 404, 'NOT_FOUND', 'This account does not exist');
		case 'precondition_failed':
			withEtag(res, outcome.current.version);
			return void res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: 'The account was changed by someone else, review the latest values', current: outcome.current });
		case 'self_protection':
			return fail(res, 409, 'SELF_PROTECTION', 'You cannot disable your own account or change your own role or permissions');
		case 'last_administrator':
			return fail(res, 409, 'LAST_ADMINISTRATOR', 'This is the only active administrator, so it cannot be disabled or demoted');
		case 'unknown_permission':
			return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', unknownPermissionErrors(outcome.ids));
		case 'role_unchanged_permissions':
			return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed',
				[{ field: 'permissionIds', code: 'ROLE_UNCHANGED', message: 'The role does not change: edit the permissions of the account instead' }]);
		case 'administrators_manage_required':
		case 'roles_manage_required':
		case 'not_allowed_for_role':
		case 'last_permission_holder':
			return refuse(res, outcome);
		case 'duplicate':
			return fail(res, 409, 'DUPLICATE_VALUE', outcome.field === 'email' ? 'This email address is already used' : 'This student number is already used',
				[{ field: outcome.field, code: 'DUPLICATE_VALUE', message: 'Already used' }]);
	}
}

/**
 * HTTP handling for user accounts (UC-29), mounted at <code>/api/v1/admin/users</code> and <code>/api/v1/admin/faculties</code>.
 * Contract envelopes (openapi.yaml): single-account responses carry <code>ETag</code>, mutations honour <code>If-Match</code> (412 when stale).
 *
 * - <code>GET|POST /users</code>, <code>GET|PATCH /users/:userId</code>, <code>PUT /users/:userId/role</code>, <code>PATCH /users/:userId/status</code> (<code>users.manage</code>)
 * - <code>GET /faculties</code> (<code>users.manage</code>)
 */
export class AdminUserController {
	private readonly service: AdminUserService;

	constructor(service: AdminUserService) {
		this.service = service;
	}

	list = (req: Request, res: Response): Promise<void> => guarded(res, 'user_list', async () => {
		const result = await this.service.list(req.query as Record<string, unknown>);
		if (result.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', result.errors);
		ok(res, paged(result.items, result.page, result.limit, result.total));
	});

	get = (req: Request, res: Response): Promise<void> => guarded(res, 'user_get', async () => {
		const user = await this.service.get(String(req.params.userId));
		if (!user) return fail(res, 404, 'NOT_FOUND', 'This account does not exist');
		withEtag(res, user.version);
		ok(res, user);
	});

	faculties = (_req: Request, res: Response): Promise<void> => guarded(res, 'faculty_list', async () => {
		ok(res, await this.service.listFaculties());
	});

	create = (req: Request, res: Response): Promise<void> => guarded(res, 'user_create', async () => {
		send(res, await this.service.create(req.body, actorOf(res)), 201, id => `/api/v1/admin/users/${encodeURIComponent(id)}`);
	});

	update = (req: Request, res: Response): Promise<void> => guarded(res, 'user_update', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		send(res, await this.service.update(String(req.params.userId), req.body, version, actorOf(res)), 200);
	});

	changeRole = (req: Request, res: Response): Promise<void> => guarded(res, 'user_role', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		send(res, await this.service.changeRole(String(req.params.userId), req.body, version, actorOf(res)), 200);
	});

	reissuePassword = (req: Request, res: Response): Promise<void> => guarded(res, 'user_password', async () => {
		const outcome = await this.service.reissueTemporaryPassword(String(req.params.userId), req.body, actorOf(res));
		if (outcome.kind === 'password') {
			res.set('Cache-Control', 'no-store');
			return ok(res, { temporaryPassword: outcome.temporaryPassword });
		}
		if (outcome.kind === 'inactive') return fail(res, 409, 'INVALID_STATE', 'This account is disabled. Enable it first');
		send(res, outcome, 200);
	});

	changeStatus = (req: Request, res: Response): Promise<void> => guarded(res, 'user_status', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		send(res, await this.service.changeStatus(String(req.params.userId), req.body, version, actorOf(res)), 200);
	});
}
