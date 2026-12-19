import type { PoolClient } from 'pg';
import { EFFECTIVE_CODES } from '../repositories/effectivePermissions.ts';
import type { ManagedRequest } from '../repositories/RequestWorkflowRepository.ts';

export class RequestError extends Error {
	readonly status: number;
	readonly code: string;

	constructor(status: number, code: string, message: string) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

export type RequestRole = 'student' | 'manager' | 'administrator';
export type RequestActor = {
	active: boolean;
	mustChangePassword: boolean;
	roles: readonly string[];
	permissions: readonly string[];
};
export type RequestScope = { kind: 'activity' | 'faculty'; id: string };
export type ScopedGrant = 'allowed' | 'denied' | 'unavailable';
export type RequestScopeProvider = (
	db: PoolClient, actor: string, scope: RequestScope
) => Promise<ScopedGrant>;
export type RequestReviewScopeProvider = (
	db: PoolClient, actor: string, scope: RequestScope,
	head: Pick<ManagedRequest, 'kind' | 'ownerId' | 'semesterId' | 'activityId'>
) => Promise<ScopedGrant>;

export function requestNotFound(): never {
	throw new RequestError(404, 'NOT_FOUND', 'The requested resource was not found');
}

export function requestUnavailable(): never {
	throw new RequestError(503, 'SERVICE_UNAVAILABLE', 'Required request context is unavailable');
}

export function requireRequestSession(actor: RequestActor | null): RequestActor {
	if (!actor) throw new RequestError(401, 'UNAUTHENTICATED', 'Sign in to continue');
	if (!actor.active) throw new RequestError(403, 'ACCOUNT_DISABLED', 'This account is disabled');
	if (actor.mustChangePassword) throw new RequestError(403, 'PASSWORD_CHANGE_REQUIRED', 'Set a new password');
	return actor;
}

export function requireRequestActor(actor: RequestActor | null, role: RequestRole, permission?: string) {
	const current = requireRequestSession(actor);
	if (current.roles.length !== 1 || current.roles[0] !== role || (permission && !current.permissions.includes(permission))) {
		throw new RequestError(403, 'FORBIDDEN', 'The required role and permission are missing');
	}
}

/** Lock existing account, role and grant rows through the request transaction. */
export async function readRequestActor(db: PoolClient, actorId: string): Promise<RequestActor | null> {
	const account = (await db.query<{ active: boolean; password: boolean }>(
		`SELECT is_active IS NOT FALSE AS active, must_change_password AS password
		 FROM "User" WHERE user_id = $1 FOR SHARE`, [actorId]
	)).rows[0];
	if (!account) return null;
	const { rows } = await db.query<{ code: string }>(
		`SELECT r.code FROM "UserRole" ur JOIN "Role" r USING (role_id)
		 WHERE ur.user_id = $1 FOR SHARE OF ur, r`, [actorId]
	);
	const permissions = await db.query<{ code: string }>(
		`SELECT effective.code FROM "User" u
		 CROSS JOIN LATERAL (${EFFECTIVE_CODES} FOR SHARE OF ur, up, p, a) effective
		 WHERE u.user_id = $1`, [actorId]
	);
	return {
		active: account.active, mustChangePassword: account.password,
		roles: rows.map(row => row.code), permissions: permissions.rows.map(row => row.code),
	};
}

export function requireRequestOwner(actor: RequestActor | null, actorId: string, ownerId: string) {
	requireRequestActor(actor, 'student', 'appeal.submit');
	if (actorId !== ownerId) requestNotFound();
}

export function requireScopedGrant(grant: ScopedGrant | undefined) {
	if (grant === undefined || grant === 'unavailable') requestUnavailable();
	if (grant !== 'allowed') requestNotFound();
}

export function requireAssignedReview(actor: RequestActor | null, actorId: string, managerId: string | null, scope: ScopedGrant | undefined) {
	requireRequestActor(actor, 'manager', 'appeal.review');
	if (actorId !== managerId) requestNotFound();
	requireScopedGrant(scope);
}

/** An evidence grant is supplied for the exact request, revision and evidence association by its owner. */
export function requireRequestEvidence(actor: RequestActor | null, input: {
	actorId: string;
	ownerId: string;
	currentAssignee: string | null;
	terminalOrHistorical: boolean;
	scope?: ScopedGrant;
	historicalGrant?: ScopedGrant;
}) {
	const current = requireRequestSession(actor);
	if (current.roles[0] === 'student') return requireRequestOwner(current, input.actorId, input.ownerId);
	if (!input.terminalOrHistorical && input.actorId === input.currentAssignee) {
		return requireAssignedReview(current, input.actorId, input.currentAssignee, input.scope);
	}
	requireRequestActor(current, 'manager');
	if (input.historicalGrant === undefined) requestNotFound();
	requireScopedGrant(input.historicalGrant);
}
