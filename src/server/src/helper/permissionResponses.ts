import type { Response } from 'express';
import type { PermissionRefusal } from '../types/PermissionModel.ts';
import { fail } from './adminResponses.ts';

/** The contract answers of the permission rules (spec 008 D-013). */
export function refuse(res: Response, refusal: PermissionRefusal): void {
	switch (refusal.kind) {
		case 'administrators_manage_required':
			return fail(res, 403, 'ADMINISTRATORS_MANAGE_REQUIRED', 'Only an account that can manage administrators may do this');
		case 'roles_manage_required':
			return fail(res, 403, 'FORBIDDEN', 'You do not have permission to change the permissions of the role default');
		case 'not_allowed_for_role':
			return fail(res, 422, 'PERMISSION_NOT_ALLOWED_FOR_ROLE', `This role cannot hold: ${refusal.codes.join(', ')}`,
				refusal.codes.map(code => ({ field: 'permissionIds', code: 'PERMISSION_NOT_ALLOWED_FOR_ROLE', message: code })));
		case 'last_permission_holder':
			return fail(res, 409, 'LAST_PERMISSION_HOLDER', `No active administrator would hold: ${refusal.codes.join(', ')}`,
				refusal.codes.map(code => ({ field: 'permissionIds', code: 'LAST_PERMISSION_HOLDER', message: code })));
	}
}

export const unknownPermissionErrors = (ids: string[]) =>
	[{ field: 'permissionIds', code: 'UNKNOWN_PERMISSION', message: `Unknown permission ids: ${ids.join(', ')}` }];
