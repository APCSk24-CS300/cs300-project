import type { Request, Response } from 'express';
import type { AdminOrganizationMemberService } from '../services/AdminOrganizationMemberService.ts';
import { fail, ok, paged } from '../helper/adminResponses.ts';
import { guarded } from './AdminUserController.ts';

const actor = (res: Response): string => String((res.locals.user as { sub: string }).sub);

/**
 * HTTP handling for the organization membership operations (UC-29, spec 007):
 * <code>GET|POST /api/v1/admin/organizations/:organizationId/members</code> and <code>PATCH .../members/:membershipId</code>.
 */
export class AdminOrganizationMemberController {
	private readonly service: AdminOrganizationMemberService;

	constructor(service: AdminOrganizationMemberService) {
		this.service = service;
	}

	list = (req: Request, res: Response): Promise<void> => guarded(res, 'org_member_list', async () => {
		const parsed = this.service.parseListQuery(req.query as Record<string, unknown>);
		if (parsed.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', parsed.errors);
		const outcome = await this.service.list(String(req.params.organizationId), parsed.value);
		if (outcome.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This organization does not exist');
		ok(res, paged(outcome.items, parsed.value.page, parsed.value.limit, outcome.totalItems));
	});

	assign = (req: Request, res: Response): Promise<void> => guarded(res, 'org_member_assign', async () => {
		const outcome = await this.service.assign(String(req.params.organizationId), req.body, { actorUserId: actor(res) });
		switch (outcome.kind) {
			case 'ok': return ok(res, outcome.member, 201);
			case 'invalid': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', outcome.errors);
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This organization does not exist');
			case 'unknown_user': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'userId', code: 'UNKNOWN_USER', message: 'This account does not exist' }]);
			case 'not_manager': return fail(res, 400, 'ROLE_POLICY_VIOLATION', 'Only an account with the manager role can be assigned to an organization');
			case 'scope_mismatch': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'scopeLevel', code: 'SCOPE_LEVEL_MISMATCH', message: `This organization takes the scope level ${outcome.expected}` }]);
			case 'duplicate': return fail(res, 409, 'DUPLICATE_VALUE', 'This manager already has an active membership in this organization');
		}
	});

	end = (req: Request, res: Response): Promise<void> => guarded(res, 'org_member_end', async () => {
		const outcome = await this.service.end(String(req.params.organizationId), String(req.params.membershipId), req.body, { actorUserId: actor(res) });
		switch (outcome.kind) {
			case 'ok': return ok(res, outcome.member);
			case 'invalid': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', outcome.errors);
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This membership does not exist in this organization');
			case 'already_ended': return fail(res, 409, 'INVALID_STATE', 'This membership has already ended');
			case 'ends_before_start': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'endsAt', code: 'BEFORE_START', message: 'The end must be after the start of the membership' }]);
		}
	});
}
