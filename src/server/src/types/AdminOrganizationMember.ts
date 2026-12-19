// Organization memberships assigned by an administrator (spec 007 D-053, D-054, UC-29). Shaped like openapi.yaml 1.6.0.
import type { ChangeContext } from './AdminUser.ts';
import type { OrganizationType } from './AdminLookup.ts';

export type ScopeLevel = 'club' | 'faculty' | 'office';
export const SCOPE_LEVELS: readonly ScopeLevel[] = ['club', 'faculty', 'office'];

/** The one scope level an organization of this type may carry (the same mapping the database back-fill uses). */
export function expectedScopeLevel(type: OrganizationType): ScopeLevel {
	return type === 'club' ? 'club' : type === 'student_affairs_office' ? 'office' : 'faculty';
}

export interface OrganizationMemberView {
	membershipId: string,
	organization: { id: string, name: string, type: OrganizationType, isActive: boolean, parentOrganizationId: string | null },
	userId: string,
	userFullName: string,
	responsibility: string,
	scopeLevel: ScopeLevel | null,
	startsAt: string,
	endsAt: string | null,
	isActive: boolean
}

export interface MemberListQuery { includeEnded: boolean, page: number, limit: number }

export interface AssignMemberInput { userId: string, responsibility: string, startsAt: string, scopeLevel: ScopeLevel }

export type MemberListOutcome = { kind: 'ok', items: OrganizationMemberView[], totalItems: number } | { kind: 'not_found' };

export type AssignOutcome =
	| { kind: 'ok', member: OrganizationMemberView }
	| { kind: 'not_found' }
	| { kind: 'unknown_user' }
	| { kind: 'not_manager' }
	| { kind: 'scope_mismatch', expected: ScopeLevel }
	| { kind: 'duplicate' };

export type EndOutcome =
	| { kind: 'ok', member: OrganizationMemberView }
	| { kind: 'not_found' }
	| { kind: 'already_ended' }
	| { kind: 'ends_before_start' };

export interface AdminOrganizationMemberStore {
	list(organizationId: string, query: MemberListQuery): Promise<MemberListOutcome>,
	/** Checks, insert and audit entry `organization.member_assign` in one transaction. */
	assign(organizationId: string, input: AssignMemberInput, ctx: ChangeContext): Promise<AssignOutcome>,
	/** Sets `endsAt`; one transaction with the audit entry `organization.member_end`. */
	end(organizationId: string, membershipId: string, endsAt: string, ctx: ChangeContext): Promise<EndOutcome>
}
