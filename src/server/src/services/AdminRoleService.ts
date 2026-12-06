import type { FieldError } from '../helper/adminResponses.ts';
import { pageParams } from '../helper/adminResponses.ts';
import type { ChangeContext } from '../types/AdminUser.ts';
import type {
	AdminAuditStore, AdminPermission, AdminRole, AdminRoleStore, AuditEntryView, AuditFilters, DefaultApply, DefaultPreview, RoleChange, RolePermissions
} from '../types/AdminRole.ts';
import { permissionIdList } from './AdminUserService.ts';

export type RoleOutcome =
	| RoleChange
	| { kind: 'invalid', errors: FieldError[] };

export type AuditListOutcome =
	| { kind: 'ok', items: AuditEntryView[], total: number, page: number, limit: number }
	| { kind: 'invalid', errors: FieldError[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** UC-29 role and permission operations: lists, and replacing the permissions of a role. */
export class AdminRoleService {
	private readonly store: AdminRoleStore;

	constructor(store: AdminRoleStore) {
		this.store = store;
	}

	listRoles(): Promise<AdminRole[]> { return this.store.listRoles(); }
	listPermissions(): Promise<AdminPermission[]> { return this.store.listPermissions(); }
	getRolePermissions(roleId: string): Promise<RolePermissions | null> { return this.store.getRolePermissions(roleId); }

	/**
	 * Replaces the whole permission set of a role. Body <code>{ permissionIds: string[], reason }</code>.
	 * The store refuses removing an administration permission from the administrator role (<code>protected_permission</code>).
	 *
	 * @example <caption>Usage</caption>
	 * await service.replaceRolePermissions('2', { permissionIds: ['900', '10'], reason: 'Managers may view reports' }, 1, { actorUserId: 'SEED-ADMIN' });
	 */
	async replaceRolePermissions(roleId: string, body: unknown, version: number | null, actor: ChangeContext): Promise<RoleOutcome> {
		if (!isRecord(body)) return { kind: 'invalid', errors: [{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }] };
		const errors: FieldError[] = Object.keys(body).filter(k => k !== 'permissionIds' && k !== 'reason')
			.map(k => ({ field: k, code: 'UNKNOWN_FIELD', message: 'This field is not allowed' }));
		const ids = body.permissionIds;
		if (!Array.isArray(ids) || ids.some(i => typeof i !== 'string' || !i.trim())) {
			errors.push({ field: 'permissionIds', code: 'INVALID_TYPE', message: 'Send a list of permission ids' });
		} else if (new Set(ids).size !== ids.length) {
			errors.push({ field: 'permissionIds', code: 'DUPLICATE_VALUE', message: 'Each permission may appear once' });
		}
		const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
		if (!reason) errors.push({ field: 'reason', code: 'REQUIRED', message: 'Enter the reason for this change' });
		else if (reason.length > 500) errors.push({ field: 'reason', code: 'TOO_LONG', message: 'Use at most 500 characters' });
		if (errors.length > 0) return { kind: 'invalid', errors };
		return this.store.replaceRolePermissions(roleId, ids as string[], version, { ...actor, reason });
	}

	previewDefault(roleId: string, actorUserId: string): Promise<DefaultPreview> {
		return this.store.previewDefault(roleId, actorUserId);
	}

	/** Body <code>{ userIds: string[], reason }</code>: the accounts of the preview the administrator confirmed. */
	async applyDefault(roleId: string, body: unknown, version: number | null, actor: ChangeContext): Promise<DefaultApply | { kind: 'invalid', errors: FieldError[] }> {
		if (!isRecord(body)) return { kind: 'invalid', errors: [{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }] };
		const errors: FieldError[] = Object.keys(body).filter(k => k !== 'userIds' && k !== 'reason')
			.map(k => ({ field: k, code: 'UNKNOWN_FIELD', message: 'This field is not allowed' }));
		const ids = permissionIdList(body.userIds, errors, 'userIds');
		if (body.userIds === undefined || ids?.length === 0) errors.push({ field: 'userIds', code: 'REQUIRED', message: 'Send the accounts of the preview' });
		const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
		if (!reason) errors.push({ field: 'reason', code: 'REQUIRED', message: 'Enter the reason for this change' });
		else if (reason.length > 500) errors.push({ field: 'reason', code: 'TOO_LONG', message: 'Use at most 500 characters' });
		if (errors.length > 0) return { kind: 'invalid', errors };
		return this.store.applyDefault(roleId, ids!, version, { ...actor, reason });
	}
}

/** Read-only access to the audit trail (UC-29, UC-30, NFR-SEC-06). */
export class AdminAuditService {
	private readonly store: AdminAuditStore;

	constructor(store: AdminAuditStore) {
		this.store = store;
	}

	/** Newest first, filtered by actor, action, entity and date range (<code>YYYY-MM-DD</code>, <code>to</code> inclusive). */
	async list(query: Record<string, unknown>): Promise<AuditListOutcome> {
		const errors: FieldError[] = [];
		const paging = pageParams(query);
		if ('errors' in paging) errors.push(...paging.errors);
		const str = (name: string): string | undefined => typeof query[name] === 'string' && (query[name] as string).trim() ? (query[name] as string).trim() : undefined;
		const from = str('from');
		const to = str('to');
		if (from && !DATE.test(from)) errors.push({ field: 'from', code: 'INVALID_FORMAT', message: 'Use YYYY-MM-DD' });
		if (to && !DATE.test(to)) errors.push({ field: 'to', code: 'INVALID_FORMAT', message: 'Use YYYY-MM-DD' });
		if (from && to && DATE.test(from) && DATE.test(to) && to < from) errors.push({ field: 'to', code: 'INVALID_RANGE', message: 'The end date must not be before the start date' });
		if (errors.length > 0 || 'errors' in paging) return { kind: 'invalid', errors };
		const filters: AuditFilters = { from, to, actorId: str('actorId'), action: str('action'), entityType: str('entityType'), entityId: str('entityId') };
		const { items, total } = await this.store.list(filters, paging.page, paging.limit);
		return { kind: 'ok', items, total, page: paging.page, limit: paging.limit };
	}
}
