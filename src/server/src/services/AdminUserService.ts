import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import type { FieldError } from '../helper/adminResponses.ts';
import { pageParams } from '../helper/adminResponses.ts';
import type {
	AdminUser, AdminUserStore, ChangeContext, FacultySummary, RoleCode, UserChange, UserFilters
} from '../types/AdminUser.ts';
import { ROLE_CODES } from '../types/AdminUser.ts';
import { generateTemporaryPassword } from './import/temporaryPassword.ts';

export interface PasswordHasher {
	hash(plain: string, saltRounds: number): Promise<string>
}

/** What a user operation can return. The first kinds come from the store, the rest from validation. */
export type UserOutcome =
	| UserChange
	| { kind: 'invalid', errors: FieldError[] }
	| { kind: 'policy_violation', message: string };

export type ReissueOutcome =
	| { kind: 'password', user: AdminUser, temporaryPassword: string }
	| { kind: 'inactive' }
	| Exclude<UserOutcome, { kind: 'ok' }>;

export type UserListOutcome =
	| { kind: 'ok', items: AdminUser[], total: number, page: number, limit: number }
	| { kind: 'invalid', errors: FieldError[] };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STUDENT_NUMBER = /^[A-Za-z0-9-]{1,30}$/;
const ONE_ROLE_GUIDANCE = 'An account has exactly one role. Use a separate account for each role';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => typeof v === 'string' ? v.trim() : undefined;

function unknownFields(body: Record<string, unknown>, allowed: string[]): FieldError[] {
	return Object.keys(body).filter(k => !allowed.includes(k))
		.map(k => ({ field: k, code: 'UNKNOWN_FIELD', message: 'This field is not allowed' }));
}

/** An optional list of permission ids: undefined when absent, errors added when it is not a list of distinct ids. */
export function permissionIdList(value: unknown, errors: FieldError[], field = 'permissionIds'): string[] | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value) || value.some(i => typeof i !== 'string' || !i.trim())) {
		errors.push({ field, code: 'INVALID_TYPE', message: 'Send a list of ids' });
		return undefined;
	}
	if (new Set(value).size !== value.length) errors.push({ field, code: 'DUPLICATE_VALUE', message: 'Each id may appear once' });
	return value as string[];
}

/** An attempt to give an account several roles, in any of the shapes a client might send. */
function wantsSeveralRoles(body: Record<string, unknown>): boolean {
	return Array.isArray(body.role) || Array.isArray(body.roles) || (typeof body.roles === 'string');
}

function requireReason(body: Record<string, unknown>, errors: FieldError[]): string | undefined {
	const reason = text(body.reason);
	if (!reason) errors.push({ field: 'reason', code: 'REQUIRED', message: 'Enter the reason for this change' });
	else if (reason.length > 500) errors.push({ field: 'reason', code: 'TOO_LONG', message: 'Use at most 500 characters' });
	return reason;
}

/**
 * UC-29 account operations: validation, the one-role rule, password hashing and mapping of store results.
 * The store applies each change and its audit entry in one transaction and enforces the self-protection and
 * last-administrator rules, so they hold even when two administrators act at once.
 */
export class AdminUserService {
	private readonly store: AdminUserStore;
	private readonly hasher: PasswordHasher;
	private readonly saltRounds: number;

	constructor(store: AdminUserStore, hasher: PasswordHasher = bcrypt, saltRounds = 10) {
		this.store = store;
		this.hasher = hasher;
		this.saltRounds = saltRounds;
	}

	/**
	 * Lists accounts with the contract filters (search, role, status, faculty, sort) and pagination.
	 * @param {Record<string, unknown>} query - The query string.
	 * @returns {Promise<UserListOutcome>}
	 *
	 * @example <caption>Usage</caption>
	 * await service.list({ role: 'student', page: '1', limit: '10' });
	 */
	async list(query: Record<string, unknown>): Promise<UserListOutcome> {
		const errors: FieldError[] = [];
		const paging = pageParams(query);
		if ('errors' in paging) errors.push(...paging.errors);
		const role = text(query.role);
		if (role !== undefined && role !== '' && !(ROLE_CODES as readonly string[]).includes(role)) {
			errors.push({ field: 'role', code: 'INVALID_VALUE', message: 'Use student, manager or administrator' });
		}
		const status = text(query.status);
		if (status !== undefined && status !== '' && status !== 'active' && status !== 'inactive') {
			errors.push({ field: 'status', code: 'INVALID_VALUE', message: 'Use active or inactive' });
		}
		const sortBy = text(query.sortBy) || 'createdAt';
		if (!['createdAt', 'fullName', 'email'].includes(sortBy)) errors.push({ field: 'sortBy', code: 'INVALID_VALUE', message: 'Use createdAt, fullName or email' });
		const sortOrder = text(query.sortOrder) || 'desc';
		if (sortOrder !== 'asc' && sortOrder !== 'desc') errors.push({ field: 'sortOrder', code: 'INVALID_VALUE', message: 'Use asc or desc' });
		if (errors.length > 0 || 'errors' in paging) return { kind: 'invalid', errors };

		const filters: UserFilters = {
			search: text(query.search) || undefined,
			role: (role || undefined) as RoleCode | undefined,
			status: (status || undefined) as 'active' | 'inactive' | undefined,
			facultyId: text(query.facultyId) || undefined,
			sortBy: sortBy as UserFilters['sortBy'],
			sortOrder: sortOrder as UserFilters['sortOrder']
		};
		const { items, total } = await this.store.list(filters, paging.page, paging.limit);
		return { kind: 'ok', items, total, page: paging.page, limit: paging.limit };
	}

	get(id: string): Promise<AdminUser | null> {
		return this.store.get(id);
	}

	listFaculties(): Promise<FacultySummary[]> {
		return this.store.listFaculties();
	}

	/**
	 * Creates one account with one role and a temporary password that the account must change at first sign-in.
	 * The user id is the student number for students and a generated <code>STF-</code> id for staff.
	 */
	async create(body: unknown, actor: ChangeContext): Promise<UserOutcome> {
		if (!isRecord(body)) return { kind: 'invalid', errors: [{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }] };
		if (wantsSeveralRoles(body)) return { kind: 'policy_violation', message: ONE_ROLE_GUIDANCE };
		const errors = unknownFields(body, ['email', 'fullName', 'role', 'studentNumber', 'facultyId', 'phoneNumber', 'initialPassword', 'reason', 'permissionIds']);
		const permissionIds = permissionIdList(body.permissionIds, errors);

		const email = text(body.email);
		if (!email) errors.push({ field: 'email', code: 'REQUIRED', message: 'Enter an email address' });
		else if (!EMAIL.test(email) || email.length > 254) errors.push({ field: 'email', code: 'INVALID_FORMAT', message: 'Enter a valid email address' });
		const fullName = text(body.fullName);
		if (!fullName) errors.push({ field: 'fullName', code: 'REQUIRED', message: 'Enter the full name' });
		else if (fullName.length > 200) errors.push({ field: 'fullName', code: 'TOO_LONG', message: 'Use at most 200 characters' });
		const role = text(body.role);
		if (!role || !(ROLE_CODES as readonly string[]).includes(role)) errors.push({ field: 'role', code: 'INVALID_VALUE', message: 'Use student, manager or administrator' });

		const studentNumber = text(body.studentNumber) || null;
		const facultyId = text(body.facultyId) || null;
		if (role === 'student') {
			if (!studentNumber) errors.push({ field: 'studentNumber', code: 'REQUIRED', message: 'Enter the student number' });
			else if (!STUDENT_NUMBER.test(studentNumber)) errors.push({ field: 'studentNumber', code: 'INVALID_FORMAT', message: 'Use letters, digits and dashes only' });
			if (!facultyId) errors.push({ field: 'facultyId', code: 'REQUIRED', message: 'Choose a faculty' });
		}
		const phone = body.phoneNumber === undefined || body.phoneNumber === null ? null : text(body.phoneNumber) ?? null;
		if (body.phoneNumber !== undefined && body.phoneNumber !== null && typeof body.phoneNumber !== 'string') {
			errors.push({ field: 'phoneNumber', code: 'INVALID_TYPE', message: 'Use text' });
		} else if (phone && phone.length > 30) errors.push({ field: 'phoneNumber', code: 'TOO_LONG', message: 'Use at most 30 characters' });

		const password = body.initialPassword;
		if (typeof password !== 'string' || password.length === 0) {
			errors.push({ field: 'initialPassword', code: 'REQUIRED', message: 'A temporary password is required' });
		} else if ([...password].length < 8) {
			errors.push({ field: 'initialPassword', code: 'TOO_SHORT', message: 'Use at least 8 characters' });
		} else if ([...password].length > 128) {
			errors.push({ field: 'initialPassword', code: 'TOO_LONG', message: 'Use at most 128 characters' });
		}
		if (errors.length > 0) return { kind: 'invalid', errors };

		const id = role === 'student' ? studentNumber! : `STF-${randomBytes(5).toString('hex').toUpperCase()}`;
		const passwordHash = await this.hasher.hash(password as string, this.saltRounds);
		return this.store.create({
			id, email: email!, fullName: fullName!, role: role as RoleCode, studentNumber, facultyId: role === 'student' ? facultyId : null,
			phoneNumber: phone, passwordHash, ...(permissionIds ? { permissionIds } : {})
		}, { ...actor, reason: text(body.reason) || undefined });
	}

	/** Edits the staff-controlled fields (full name, phone number). Requires a reason. */
	async update(id: string, body: unknown, version: number | null, actor: ChangeContext): Promise<UserOutcome> {
		if (!isRecord(body)) return { kind: 'invalid', errors: [{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }] };
		const errors = unknownFields(body, ['fullName', 'phoneNumber', 'reason']);
		const patch: { fullName?: string, phoneNumber?: string | null } = {};
		if (body.fullName !== undefined) {
			const fullName = text(body.fullName);
			if (!fullName) errors.push({ field: 'fullName', code: 'REQUIRED', message: 'Enter the full name' });
			else if (fullName.length > 200) errors.push({ field: 'fullName', code: 'TOO_LONG', message: 'Use at most 200 characters' });
			else patch.fullName = fullName;
		}
		if (body.phoneNumber !== undefined) {
			if (body.phoneNumber === null) patch.phoneNumber = null;
			else if (typeof body.phoneNumber !== 'string') errors.push({ field: 'phoneNumber', code: 'INVALID_TYPE', message: 'Use text' });
			else if (body.phoneNumber.trim().length > 30) errors.push({ field: 'phoneNumber', code: 'TOO_LONG', message: 'Use at most 30 characters' });
			else patch.phoneNumber = body.phoneNumber.trim() || null;
		}
		if (body.fullName === undefined && body.phoneNumber === undefined) {
			errors.push({ field: 'body', code: 'NO_CHANGE', message: 'Send at least one of fullName or phoneNumber' });
		}
		const reason = requireReason(body, errors);
		if (errors.length > 0) return { kind: 'invalid', errors };
		return this.store.update(id, patch, version, { ...actor, reason });
	}

	/**
	 * Issues a new temporary password for one account (recovery after a lost import-confirm response). The server generates
	 * it by the create-account wizard's rule, stores only its hash, marks the account as requiring a password change, and
	 * returns the value once. The audit entry never contains it. An inactive account is refused.
	 */
	async reissueTemporaryPassword(id: string, body: unknown, actor: ChangeContext): Promise<ReissueOutcome> {
		if (!isRecord(body)) return { kind: 'invalid', errors: [{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }] };
		const errors = unknownFields(body, ['reason']);
		const reason = requireReason(body, errors);
		if (errors.length > 0) return { kind: 'invalid', errors };
		const user = await this.store.get(id);
		if (!user) return { kind: 'not_found' };
		if (user.status !== 'active') return { kind: 'inactive' };
		const temporaryPassword = generateTemporaryPassword({ fullName: user.fullName, role: user.role ?? 'student', studentNumber: user.studentNumber });
		const passwordHash = await this.hasher.hash(temporaryPassword, this.saltRounds);
		const result = await this.store.setTemporaryPassword(id, passwordHash, { ...actor, reason });
		if (result.kind !== 'ok') return result;
		return { kind: 'password', user: result.user, temporaryPassword };
	}

	/** Changes the single role. A request with several roles is refused with guidance (UC-29 A11). */
	async changeRole(id: string, body: unknown, version: number | null, actor: ChangeContext): Promise<UserOutcome> {
		if (!isRecord(body)) return { kind: 'invalid', errors: [{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }] };
		if (wantsSeveralRoles(body)) return { kind: 'policy_violation', message: ONE_ROLE_GUIDANCE };
		const errors = unknownFields(body, ['role', 'reason', 'permissionIds']);
		const permissionIds = permissionIdList(body.permissionIds, errors);
		const role = text(body.role);
		if (!role || !(ROLE_CODES as readonly string[]).includes(role)) errors.push({ field: 'role', code: 'INVALID_VALUE', message: 'Use student, manager or administrator' });
		const reason = requireReason(body, errors);
		if (errors.length > 0) return { kind: 'invalid', errors };
		return this.store.changeRole(id, role as RoleCode, version, { ...actor, reason }, permissionIds);
	}

	/** Enables (<code>active</code>) or disables (<code>inactive</code>) the account. Accounts are never deleted. */
	async changeStatus(id: string, body: unknown, version: number | null, actor: ChangeContext): Promise<UserOutcome> {
		if (!isRecord(body)) return { kind: 'invalid', errors: [{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }] };
		const errors = unknownFields(body, ['status', 'reason']);
		const status = text(body.status);
		if (status !== 'active' && status !== 'inactive') errors.push({ field: 'status', code: 'INVALID_VALUE', message: 'Use active or inactive' });
		const reason = requireReason(body, errors);
		if (errors.length > 0) return { kind: 'invalid', errors };
		return this.store.changeStatus(id, status === 'active', version, { ...actor, reason });
	}
}
