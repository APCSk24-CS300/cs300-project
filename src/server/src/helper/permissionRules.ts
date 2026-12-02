// The permission rules of specs/008-permission-model as plain functions, shared by the SQL repositories and the test fakes.
import type { RoleCode } from '../types/AdminUser.ts';
import { ADMINISTRATORS_MANAGE, GUARDED_PERMISSIONS, type ReadOnlyReason } from '../types/PermissionModel.ts';

/** One administrator account with the codes of its own set. */
export interface AdministratorState { id: string, active: boolean, codes: string[] }

/** Whether this administrator is active and holds the code. */
export const holds = (admins: AdministratorState[], id: string, code: string): boolean =>
	admins.some(a => a.id === id && a.active && a.codes.includes(code));

const held = (admins: AdministratorState[], code: string): boolean => admins.some(a => a.active && a.codes.includes(code));

/**
 * The guarded codes a change would leave without any active holder. A code nobody held before is not reported, so a
 * database that is already broken can still be changed, and so repaired (D-023).
 *
 * @example <caption>Usage</caption>
 * lostPermissions(before, after); // ['administrators.manage']
 */
export const lostPermissions = (before: AdministratorState[], after: AdministratorState[]): string[] =>
	GUARDED_PERMISSIONS.filter(code => held(before, code) && !held(after, code));

/** The wanted codes that the role can never hold. */
export const outsideCeiling = (codes: string[], allowed: string[]): string[] => codes.filter(c => !allowed.includes(c)).sort();

export const sameSet = (a: string[], b: string[]): boolean => {
	const left = new Set(a), right = new Set(b);
	return left.size === right.size && [...left].every(x => right.has(x));
};

/** What applying a role default gives an account: the default, keeping administrators.manage as the account has it (D-010). */
export function appliedDefault(current: string[], defaults: string[]): string[] {
	const next = defaults.filter(c => c !== ADMINISTRATORS_MANAGE);
	if (current.includes(ADMINISTRATORS_MANAGE)) next.push(ADMINISTRATORS_MANAGE);
	return next.sort();
}

export const difference = (from: string[], to: string[]): { added: string[], removed: string[] } => ({
	added: to.filter(c => !from.includes(c)).sort(),
	removed: from.filter(c => !to.includes(c)).sort()
});

/** Why the caller may not change an account's permissions, or null when they may. */
export function readOnlyReason(actorId: string, actorCodes: string[], targetId: string, targetRole: RoleCode): ReadOnlyReason | null {
	if (actorId === targetId) return 'self';
	if (!actorCodes.includes('roles.manage')) return 'roles_manage_required';
	if (targetRole === 'administrator' && !actorCodes.includes(ADMINISTRATORS_MANAGE)) return 'administrators_manage_required';
	return null;
}
