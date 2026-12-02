import type { ImportRow, ImportRowError } from '../../../types/AdminImport.ts';
import type { ImportUserInfo, RoleCode } from '../../../types/AdminUser.ts';
import { ROLE_CODES } from '../../../types/AdminUser.ts';
import type { ParsedRecord } from '../parsers.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STUDENT_NUMBER = /^[A-Za-z0-9-]{1,30}$/;

export interface UserImportContext {
	/** Faculty ids that exist. */
	facultyIds: Set<string>,
	/** Existing accounts that match an email or id in the file. */
	existing: ImportUserInfo[],
	/** Active administrators in the whole system right now. */
	activeAdministrators: number,
	/** The administrator running the import (cannot demote themselves). */
	actorId: string,
	/** Whether they hold administrators.manage, needed for every row that concerns an administrator. */
	administratorsManage: boolean
}

const needsGovernance = () => err('role', 'ADMINISTRATORS_MANAGE_REQUIRED', 'Only an account that can manage administrators may import this row');

const err = (field: string, code: string, message: string): ImportRowError => ({ field, code, message });
const isRole = (value: string): value is RoleCode => (ROLE_CODES as readonly string[]).includes(value);

function row(rowNumber: number, errors: ImportRowError[], action: ImportRow['action'], proposed: Record<string, unknown>): ImportRow {
	return { rowNumber, status: errors.length === 0 ? 'valid' : 'invalid', action: errors.length === 0 ? action : null, errors, proposedValues: proposed };
}

/**
 * Validates a <code>users</code> file (columns email, fullName, role, studentNumber, facultyId, phoneNumber). Every row is
 * checked; nothing is written. A repeated email or student number in the file, or one that already exists, is
 * <code>DUPLICATE_VALUE</code>; the first occurrence in the file stays valid.
 *
 * @example <caption>Usage</caption>
 * const rows = validateUsersRows(records, { facultyIds, existing, activeAdministrators: 2, actorId: 'SEED-ADMIN' });
 */
export function validateUsersRows(records: ParsedRecord[], ctx: UserImportContext): ImportRow[] {
	const existingEmails = new Set(ctx.existing.map(u => u.email.toLowerCase()));
	const existingIds = new Set(ctx.existing.map(u => u.id));
	const seenEmails = new Set<string>();
	const seenIds = new Set<string>();

	return records.map((r, index) => {
		const errors: ImportRowError[] = [];
		const email = (r.email ?? '').trim();
		const fullName = (r.fullname ?? '').trim();
		const role = (r.role ?? '').trim().toLowerCase();
		const studentNumber = (r.studentnumber ?? '').trim();
		const facultyId = (r.facultyid ?? '').trim();
		const phoneNumber = (r.phonenumber ?? '').trim();

		if (!email) errors.push(err('email', 'REQUIRED', 'Enter an email address'));
		else if (!EMAIL.test(email) || email.length > 254) errors.push(err('email', 'INVALID_FORMAT', 'Enter a valid email address'));
		else if (existingEmails.has(email.toLowerCase()) || seenEmails.has(email.toLowerCase())) errors.push(err('email', 'DUPLICATE_VALUE', 'This email is already used'));
		if (!fullName) errors.push(err('fullName', 'REQUIRED', 'Enter the full name'));
		else if (fullName.length > 200) errors.push(err('fullName', 'TOO_LONG', 'Use at most 200 characters'));
		if (!role) errors.push(err('role', 'REQUIRED', 'Enter a role'));
		else if (!isRole(role)) errors.push(err('role', 'INVALID_ROLE', 'Use student, manager or administrator'));
		if (role === 'administrator' && !ctx.administratorsManage) errors.push(needsGovernance());
		if (phoneNumber.length > 30) errors.push(err('phoneNumber', 'TOO_LONG', 'Use at most 30 characters'));
		if (role === 'student') {
			if (!studentNumber) errors.push(err('studentNumber', 'REQUIRED', 'A student needs a student number'));
			else if (!STUDENT_NUMBER.test(studentNumber)) errors.push(err('studentNumber', 'INVALID_FORMAT', 'Use letters, digits and dashes only'));
			else if (existingIds.has(studentNumber) || seenIds.has(studentNumber)) errors.push(err('studentNumber', 'DUPLICATE_VALUE', 'This student number is already used'));
			if (!facultyId) errors.push(err('facultyId', 'REQUIRED', 'A student needs a faculty'));
			else if (!ctx.facultyIds.has(facultyId)) errors.push(err('facultyId', 'UNKNOWN_FACULTY', 'This faculty does not exist'));
		}
		if (EMAIL.test(email)) seenEmails.add(email.toLowerCase());
		if (role === 'student' && studentNumber) seenIds.add(studentNumber);

		return row(index + 1, errors, 'create', {
			email, fullName, role,
			studentNumber: role === 'student' ? studentNumber || null : null,
			facultyId: role === 'student' ? facultyId || null : null,
			phoneNumber: phoneNumber || null
		});
	});
}

/**
 * Validates a <code>user-role</code> file (columns email, role). Rules: the account must exist (<code>UNKNOWN_USER</code>),
 * the role must be one of the three (<code>INVALID_ROLE</code>), an account listed twice is rejected on every line
 * because an account has exactly one role (<code>ROLE_POLICY_VIOLATION</code>), an unchanged role is a valid no-op
 * (<code>none</code>), and the file may not demote the running administrator or leave no active administrator.
 */
export function validateUserRoleRows(records: ParsedRecord[], ctx: UserImportContext): ImportRow[] {
	const byEmail = new Map(ctx.existing.map(u => [u.email.toLowerCase(), u]));
	const counts = new Map<string, number>();
	for (const r of records) {
		const key = (r.email ?? '').trim().toLowerCase();
		if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
	}

	const rows = records.map((r, index) => {
		const errors: ImportRowError[] = [];
		const email = (r.email ?? '').trim();
		const role = (r.role ?? '').trim().toLowerCase();
		const user = byEmail.get(email.toLowerCase());
		if (!email) errors.push(err('email', 'REQUIRED', 'Enter the account email'));
		else if (!user) errors.push(err('email', 'UNKNOWN_USER', 'No account has this email'));
		else if ((counts.get(email.toLowerCase()) ?? 0) > 1) {
			errors.push(err('email', 'ROLE_POLICY_VIOLATION', 'An account has exactly one role, but this account is listed more than once'));
		}
		if (!role) errors.push(err('role', 'REQUIRED', 'Enter a role'));
		else if (!isRole(role)) errors.push(err('role', 'INVALID_ROLE', 'Use student, manager or administrator'));
		else if (user && role === 'student' && user.role !== 'student' && !user.facultyId) {
			errors.push(err('role', 'UNKNOWN_FACULTY', 'A student needs a faculty first'));
		}
		if (errors.length === 0 && user && isRole(role)) {
			if (user.role === 'administrator' && user.active && role !== 'administrator' && user.id === ctx.actorId) {
				errors.push(err('role', 'ROLE_POLICY_VIOLATION', 'You cannot demote your own account'));
			} else if (user.id === ctx.actorId && user.role !== role) {
				errors.push(err('role', 'ROLE_POLICY_VIOLATION', 'You cannot change your own role'));
			} else if (user.role !== role && (user.role === 'administrator' || role === 'administrator') && !ctx.administratorsManage) {
				errors.push(needsGovernance());
			}
		}
		const unchanged = user !== undefined && user.role === role;
		return row(index + 1, errors, unchanged ? 'none' : 'update', { email, role, userId: user?.id ?? null, currentRole: user?.role ?? null });
	});

	// The file must not leave the system without an active administrator.
	const demoted = rows.filter(r => r.status === 'valid' && r.action === 'update'
		&& r.proposedValues.currentRole === 'administrator' && r.proposedValues.role !== 'administrator'
		&& byEmail.get(String(r.proposedValues.email).toLowerCase())?.active);
	if (demoted.length > 0 && ctx.activeAdministrators - demoted.length < 1) {
		for (const d of demoted) {
			d.status = 'invalid';
			d.action = null;
			d.errors.push(err('role', 'ROLE_POLICY_VIOLATION', 'This change would leave no active administrator'));
		}
	}
	return rows;
}
