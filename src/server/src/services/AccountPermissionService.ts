import type { FieldError } from '../helper/adminResponses.ts';
import type { ChangeContext } from '../types/AdminUser.ts';
import type { AccountPermissionChange, AccountPermissions, AccountPermissionStore } from '../types/PermissionModel.ts';
import { permissionIdList } from './AdminUserService.ts';

export type AccountPermissionOutcome =
	| AccountPermissionChange
	| { kind: 'invalid', errors: FieldError[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** UC-29: the permissions of one account. The store enforces the rules inside its transaction. */
export class AccountPermissionService {
	private readonly store: AccountPermissionStore;

	constructor(store: AccountPermissionStore) {
		this.store = store;
	}

	get(userId: string, actorUserId: string): Promise<AccountPermissions | null> {
		return this.store.get(userId, actorUserId);
	}

	/** Body <code>{ permissionIds: string[], reason }</code>: the complete new set of the account. */
	async replace(userId: string, body: unknown, version: number | null, actor: ChangeContext): Promise<AccountPermissionOutcome> {
		if (!isRecord(body)) return { kind: 'invalid', errors: [{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }] };
		const errors: FieldError[] = Object.keys(body).filter(k => k !== 'permissionIds' && k !== 'reason')
			.map(k => ({ field: k, code: 'UNKNOWN_FIELD', message: 'This field is not allowed' }));
		if (body.permissionIds === undefined) errors.push({ field: 'permissionIds', code: 'REQUIRED', message: 'Send the complete list of permission ids' });
		const ids = permissionIdList(body.permissionIds, errors);
		const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
		if (!reason) errors.push({ field: 'reason', code: 'REQUIRED', message: 'Enter the reason for this change' });
		else if (reason.length > 500) errors.push({ field: 'reason', code: 'TOO_LONG', message: 'Use at most 500 characters' });
		if (errors.length > 0) return { kind: 'invalid', errors };
		return this.store.replace(userId, ids!, version, { ...actor, reason });
	}
}
