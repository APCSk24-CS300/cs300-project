import type { PoolClient } from 'pg';
import { changeOrigin, type OriginMembership, type OriginOrganization } from '../helper/parentScope.ts';
import type { ChangeOrigin } from '../types/ManagerActivity.ts';

type Queryable = Pick<PoolClient, 'query'>;

/**
 * Reads, with the caller's transaction, where a change of this activity by this person comes from (D-099): the owning organization with its
 * parents, and the person's active scoped memberships. The depth limit stops a cycle in the parent links.
 */
export async function originForActivity(client: Queryable, userId: string, activityId: string): Promise<ChangeOrigin | undefined> {
	const chain = await client.query<{ organization_id: string, name: string }>(
		`WITH RECURSIVE up(organization_id, name, parent_organization_id, depth) AS (
			SELECT o.organization_id, o.name, o.parent_organization_id, 0 FROM "Organization" o
			JOIN "Activity" a ON a.organization_id = o.organization_id WHERE a.activity_id = $1
			UNION ALL
			SELECT p.organization_id, p.name, p.parent_organization_id, up.depth + 1 FROM "Organization" p
			JOIN up ON p.organization_id = up.parent_organization_id WHERE up.depth < 20
		 ) SELECT organization_id::text AS organization_id, name FROM up ORDER BY depth`, [activityId]);
	const mine = await client.query<{ organization_id: string, name: string, scope_level: OriginMembership['level'] }>(
		`SELECT m.organization_id::text AS organization_id, o.name, m.scope_level FROM "OrganizationMember" m
		 JOIN "Organization" o ON o.organization_id = m.organization_id
		 WHERE m.user_id = $1 AND m.scope_level IS NOT NULL AND m.starts_at <= CURRENT_TIMESTAMP AND (m.ends_at IS NULL OR m.ends_at > CURRENT_TIMESTAMP)
		 ORDER BY m.organization_id`, [userId]);
	const organizations: OriginOrganization[] = chain.rows.map(r => ({ organizationId: r.organization_id, name: r.name }));
	return changeOrigin(mine.rows.map(r => ({ organizationId: r.organization_id, name: r.name, level: r.scope_level })), organizations);
}
