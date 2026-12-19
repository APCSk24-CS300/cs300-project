/**
 * The codes an account holds now (spec 008 FR-006): its own set, inside the allowed set of its current role. The role
 * default (<code>"RolePermission"</code>) never grants anything by itself. A sub-query correlated with <code>u.user_id</code>.
 */
export const EFFECTIVE_PERMISSION_JOINS = `JOIN "UserPermission" up ON up.user_id = ur.user_id
	JOIN "Permission" p ON p.permission_id = up.permission_id
	JOIN "RoleAllowedPermission" a ON a.role_id = ur.role_id AND a.permission_code = p.code`;

export const EFFECTIVE_CODES = `SELECT p.code FROM "UserRole" ur
	${EFFECTIVE_PERMISSION_JOINS}
	WHERE ur.user_id = u.user_id ORDER BY p.code`;
