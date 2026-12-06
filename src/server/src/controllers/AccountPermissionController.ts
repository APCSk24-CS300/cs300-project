import type { Request, Response } from 'express';
import type { AccountPermissionService } from '../services/AccountPermissionService.ts';
import { fail, ok, withEtag } from '../helper/adminResponses.ts';
import { refuse, unknownPermissionErrors } from '../helper/permissionResponses.ts';
import { guarded, readIfMatch } from './AdminUserController.ts';

const subOf = (res: Response): string => String((res.locals.user as { sub: string }).sub);

/**
 * HTTP handling for the permissions of one account, <code>GET|PUT /api/v1/admin/users/:userId/permissions</code> (UC-29).
 */
export class AccountPermissionController {
	private readonly service: AccountPermissionService;

	constructor(service: AccountPermissionService) {
		this.service = service;
	}

	get = (req: Request, res: Response): Promise<void> => guarded(res, 'account_permissions', async () => {
		const value = await this.service.get(String(req.params.userId), subOf(res));
		if (!value) return fail(res, 404, 'NOT_FOUND', 'This account does not exist');
		withEtag(res, value.version);
		ok(res, value);
	});

	replace = (req: Request, res: Response): Promise<void> => guarded(res, 'account_permissions_replace', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		const outcome = await this.service.replace(String(req.params.userId), req.body, version, { actorUserId: subOf(res) });
		switch (outcome.kind) {
			case 'ok':
				withEtag(res, outcome.value.version);
				return ok(res, outcome.value);
			case 'invalid':
				return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', outcome.errors);
			case 'unknown_permission':
				return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', unknownPermissionErrors(outcome.ids));
			case 'not_found':
				return fail(res, 404, 'NOT_FOUND', 'This account does not exist');
			case 'self_protection':
				return fail(res, 409, 'SELF_PROTECTION', 'You cannot change your own permissions');
			case 'precondition_failed':
				withEtag(res, outcome.current.version);
				return void res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: 'The account was changed by someone else, review the latest permissions', current: outcome.current });
			default:
				return refuse(res, outcome);
		}
	});
}
