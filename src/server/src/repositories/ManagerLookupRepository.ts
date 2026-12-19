import type { Pool, PoolClient } from 'pg';
import type { ManagerCategory, ManagerFaculty, ManagerLookupStore, ManagerOrganization, ManagerSemester } from '../types/ManagerActivity.ts';
import { AdminLookupRepository } from './AdminLookupRepository.ts';
import { ManagerActivityRepository } from './ManagerActivityRepository.ts';

export async function activeActivityCategories(db: Pick<PoolClient, 'query'>) {
	const { rows } = await db.query<{ id: string; name: string }>(
		'SELECT category_id::text AS id, name FROM "ActivityCategory" WHERE is_active = TRUE ORDER BY name, category_id');
	return rows;
}

/** Read-only lookups for the manager forms (UC-18, UC-20): the caller's own organizations, and the faculties for eligibility. */
export class ManagerLookupRepository implements ManagerLookupStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	/** Every active organization in the caller's scope (D-055): own memberships and the organizations below them. */
	async organizations(userId: string): Promise<ManagerOrganization[]> {
		const ids = (await new ManagerActivityRepository(this.pool).scopeFor(userId)).organizationIds.map(Number);
		if (ids.length === 0) return [];
		const { rows } = await this.pool.query<{ id: string, name: string, type: string, parent: string | null }>(
			`SELECT o.organization_id::text AS id, o.name, o.type, o.parent_organization_id::text AS parent FROM "Organization" o
			 WHERE o.organization_id = ANY($1::bigint[]) AND o.is_active = TRUE ORDER BY o.name, id`, [ids]);
		const own = await this.pool.query<{ id: string, level: ManagerOrganization['scopeLevel'] }>(
			`SELECT organization_id::text AS id, scope_level AS level FROM "OrganizationMember"
			 WHERE user_id = $1 AND scope_level IS NOT NULL AND starts_at <= CURRENT_TIMESTAMP AND (ends_at IS NULL OR ends_at > CURRENT_TIMESTAMP)`, [userId]);
		const levels = new Map(own.rows.map(r => [r.id, r.level]));
		return rows.map(r => ({
			organizationId: r.id, name: r.name, type: r.type as ManagerOrganization['type'],
			scopeLevel: levels.get(r.id) ?? null, parentOrganizationId: r.parent, via: levels.has(r.id) ? 'membership' as const : 'descendant' as const
		}));
	}

	async categories(): Promise<ManagerCategory[]> {
		const rows = await activeActivityCategories(this.pool);
		return rows.map(r => ({ categoryId: r.id, name: r.name }));
	}

	async semesterList(): Promise<ManagerSemester[]> {
		return new AdminLookupRepository(this.pool).listSemesters();
	}

	async faculties(): Promise<ManagerFaculty[]> {
		const { rows } = await this.pool.query<{ id: string, code: string, name: string }>('SELECT faculty_id AS id, code, name FROM "Faculty" ORDER BY name');
		return rows.map(r => ({ facultyId: r.id, code: r.code, name: r.name }));
	}
}
