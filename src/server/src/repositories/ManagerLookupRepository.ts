import type { Pool } from 'pg';
import type { ManagerCategory, ManagerFaculty, ManagerLookupStore, ManagerOrganization, ManagerSemester } from '../types/ManagerActivity.ts';
import { semesterName } from './AdminLookupRepository.ts';

const TYPE_OUT: Record<string, ManagerOrganization['type']> = { club: 'club', faculty: 'faculty_unit', department: 'department', student_affairs_office: 'student_affairs_office' };

/** Read-only lookups for the manager forms (UC-18, UC-20): the caller's own organizations, and the faculties for eligibility. */
export class ManagerLookupRepository implements ManagerLookupStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async organizations(userId: string): Promise<ManagerOrganization[]> {
		const { rows } = await this.pool.query<{ id: string, name: string, type: string }>(
			`SELECT DISTINCT o.organization_id::text AS id, o.name, o.type FROM "Organization" o
			 JOIN "OrganizationMember" m ON m.organization_id = o.organization_id
			 WHERE m.user_id = $1 AND m.starts_at <= CURRENT_TIMESTAMP AND (m.ends_at IS NULL OR m.ends_at > CURRENT_TIMESTAMP) AND o.is_active = TRUE
			 ORDER BY o.name, id`, [userId]);
		return rows.map(r => ({ organizationId: r.id, name: r.name, type: TYPE_OUT[r.type] ?? 'department' }));
	}

	async categories(): Promise<ManagerCategory[]> {
		const { rows } = await this.pool.query<{ id: string, name: string }>('SELECT category_id::text AS id, name FROM "ActivityCategory" WHERE is_active = TRUE ORDER BY name, category_id');
		return rows.map(r => ({ categoryId: r.id, name: r.name }));
	}

	async semesterList(): Promise<ManagerSemester[]> {
		const { rows } = await this.pool.query<{ id: number, code: string, starts: string, ends: string, current: boolean }>(
			`SELECT semester_id AS id, btrim(quarter_academic_year) AS code, to_char(starts_at, 'YYYY-MM-DD') AS starts, to_char(ends_at, 'YYYY-MM-DD') AS ends,
			        (starts_at <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND ends_at >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS current
			 FROM "Semester" ORDER BY starts_at DESC, semester_id DESC`);
		return rows.map(r => ({ semesterId: String(r.id), code: r.code, name: semesterName(r.code), startDate: r.starts, endDate: r.ends, isCurrent: r.current }));
	}

	async faculties(): Promise<ManagerFaculty[]> {
		const { rows } = await this.pool.query<{ id: string, code: string, name: string }>('SELECT faculty_id AS id, code, name FROM "Faculty" ORDER BY name');
		return rows.map(r => ({ facultyId: r.id, code: r.code, name: r.name }));
	}
}
