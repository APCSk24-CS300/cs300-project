import type { PoolClient } from 'pg';
import { ManagerActivityRepository } from '../repositories/ManagerActivityRepository.ts';

import { EFFECTIVE_PERMISSION_JOINS } from '../repositories/effectivePermissions.ts';

type Queryable = Pick<PoolClient, 'query'>;
type StudentPermission = 'participation.read_own' | 'score.read_own';

export class Function7Error extends Error {
	readonly status: number;
	readonly code: string;

	constructor(status: number, code: string, message: string) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

export function missing(): never {
	throw new Function7Error(404, 'NOT_FOUND', 'The requested resource was not found');
}

export async function requireActor(db: Queryable, actor: string, role: 'manager' | 'student', permissions: readonly string[], lock: boolean) {
	const account = await db.query<{ is_active: boolean | null; must_change_password: boolean }>(
		`SELECT is_active, must_change_password FROM "User" WHERE user_id = $1 ${lock ? 'FOR SHARE' : ''}`, [actor]);
	if (!account.rows[0]) throw new Function7Error(401, 'UNAUTHENTICATED', 'Sign in to continue');
	if (account.rows[0].is_active === false) throw new Function7Error(403, 'ACCOUNT_DISABLED', 'This account is disabled');
	if (account.rows[0].must_change_password) throw new Function7Error(403, 'PASSWORD_CHANGE_REQUIRED', 'Set a new password');
	const grant = await db.query(`SELECT 1 FROM "UserRole" ur JOIN "Role" r USING (role_id)
		${EFFECTIVE_PERMISSION_JOINS}
		WHERE ur.user_id = $1 AND r.code = $2 AND p.code = ANY($3::text[])
		AND NOT EXISTS (SELECT 1 FROM "UserRole" other WHERE other.user_id = ur.user_id AND other.role_id <> ur.role_id)
		${lock ? 'FOR SHARE OF ur, r, up, p, a' : ''}`, [actor, role, permissions]);
	if (!grant.rowCount) throw new Function7Error(403, 'FORBIDDEN', 'The required role and permission are missing');
}

/** Own-view callers provide only the bearer subject and the accepted permission set. */
export async function function7StudentIdentity(db: Queryable, actor: string, permissions: readonly StudentPermission[]) {
	await requireActor(db, actor, 'student', permissions, false);
	const student = await db.query<{ user_id: string }>('SELECT user_id FROM "Student" WHERE user_id = $1', [actor]);
	if (!student.rows[0]) return missing();
	return student.rows[0].user_id;
}

export async function attendanceAccess(db: Queryable, actor: string, activityId: string, lock: boolean, permission = 'attendance.record') {
	// Align with the registration and activity writer ordering.
	const activity = await db.query<{ organization_id: string; status: string; version: number; min_attended_sessions: number | null }>(
		`SELECT organization_id::text, status, version, min_attended_sessions FROM "Activity"
		 WHERE activity_id = $1 ${lock ? 'FOR UPDATE' : ''}`, [activityId]);
	await requireActor(db, actor, 'manager', [permission], lock);
	const head = activity.rows[0];
	if (!head) return missing();
	if (lock) {
		await db.query('SELECT 1 FROM "OrganizationMember" WHERE user_id = $1 FOR SHARE', [actor]);
		// Parent changes affect faculty scope. Lock the activity's current ancestry through commit.
		await db.query(`WITH RECURSIVE ancestors AS (
			SELECT organization_id, parent_organization_id FROM "Organization" WHERE organization_id = $1
			UNION
			SELECT o.organization_id, o.parent_organization_id FROM "Organization" o
			JOIN ancestors a ON a.parent_organization_id = o.organization_id
		) SELECT o.organization_id FROM "Organization" o JOIN ancestors a USING (organization_id)
		  ORDER BY o.organization_id FOR SHARE OF o`, [head.organization_id]);
	}
	const scope = await ManagerActivityRepository.readScope(db, actor);
	if (!scope.organizationIds.includes(head.organization_id)) return missing();
	const assignment = await db.query(`SELECT 1 FROM "ActivityManage" WHERE activity_id = $1 AND user_id = $2
		${lock ? 'FOR SHARE' : ''}`, [activityId, actor]);
	if (!assignment.rowCount && !scope.office) return missing();
	return { ...head, officeOverride: !assignment.rowCount };
}

export async function hasVerificationNoticeAccess(db: Queryable, actor: string, activityId: string, lock: boolean) {
	try {
		const head = await attendanceAccess(db, actor, activityId, lock);
		if (head.officeOverride || head.status !== 'completed') return false;
		const { rowCount } = await db.query(`SELECT FROM "Manager" m JOIN "User" u USING (user_id)
			WHERE m.user_id=$1 AND u.is_active IS TRUE`, [actor]);
		return rowCount === 1;
	} catch (error) {
		if (error instanceof Function7Error && [401, 403, 404].includes(error.status)) return false;
		throw error;
	}
}
