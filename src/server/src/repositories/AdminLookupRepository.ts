import { localizedName } from '../helper/localizedName.ts';
import type { Pool } from 'pg';
import type { AdminLookupStore, AdminOrganization, AdminSemester, OrganizationQuery, OrganizationType } from '../types/AdminLookup.ts';
import { semesterContainsToday } from './SemesterRepository.ts';

/** `quarter_academic_year` is the term digit followed by the year ('12026' = term 1 of 2026-2027). */
export function semesterName(code: string): string {
	const m = /^(\d)(\d{4})$/.exec(code.trim());
	return m ? `Semester ${m[1]}, ${m[2]}-${Number(m[2]) + 1}` : code.trim();
}


/** Escapes LIKE wildcards so a search for "100%" is literal. */
export function likePattern(text: string): string {
	return `%${text.replace(/[\\%_]/g, c => `\\${c}`)}%`;
}

/**
 * Read-only <code>AdminLookupStore</code> over "Semester" and "Organization". Only SELECT statements; every value is a
 * bound parameter. A database error is thrown, never turned into an empty list.
 *
 * @example <caption>Usage</caption>
 * const store = new AdminLookupRepository(DbConnection.pool);
 * const semesters = await store.listSemesters();
 */
export class AdminLookupRepository implements AdminLookupStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async listSemesters(): Promise<AdminSemester[]> {
		const { rows } = await this.pool.query<{ id: number, code: string, starts: string, ends: string, current: boolean }>(
			`SELECT semester_id AS id, btrim(quarter_academic_year) AS code, to_char(starts_at, 'YYYY-MM-DD') AS starts,
			        to_char(ends_at, 'YYYY-MM-DD') AS ends,
			        (${semesterContainsToday}) AND (count(*) FILTER (WHERE ${semesterContainsToday}) OVER ())=1 AS current
			 FROM "Semester" s ORDER BY starts_at DESC, semester_id DESC`);
		return rows.map(r => ({ semesterId: String(r.id), code: r.code, name: semesterName(r.code), startDate: r.starts, endDate: r.ends, isCurrent: r.current }));
	}

	async listOrganizations(q: OrganizationQuery): Promise<{ items: AdminOrganization[], totalItems: number }> {
		const params: unknown[] = [];
		const where: string[] = [];
		const bind = (v: unknown) => { params.push(v); return `$${params.length}`; };
		if (q.search) { const p = bind(likePattern(q.search)); where.push(`(name ILIKE ${p} ESCAPE '\\' OR name_vi ILIKE ${p} ESCAPE '\\' OR name_en ILIKE ${p} ESCAPE '\\' OR code ILIKE ${p} ESCAPE '\\')`); }
		if (q.type) where.push(`type = ${bind(q.type)}`);
		if (q.isActive !== undefined) where.push(`is_active = ${bind(q.isActive)}`);
		const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
		const total = await this.pool.query<{ n: string }>(`SELECT COUNT(*) AS n FROM "Organization" ${clause}`, [...params]);
		const { rows } = await this.pool.query<{ id: string, name: string, type: string, active: boolean, parent: string | null, code: string | null,
			name_vi: string | null, name_en: string | null, faculty_id: string | null, version: number, updated_at: Date }>(
			`SELECT organization_id::text AS id, name, type, is_active AS active, parent_organization_id::text AS parent, code, name_vi, name_en, faculty_id,
			        version, updated_at FROM "Organization" ${clause}
			 ORDER BY lower(name), organization_id LIMIT ${bind(q.limit)} OFFSET ${bind((q.page - 1) * q.limit)}`, params);
		return { items: rows.map(r => ({
			id: r.id, name: localizedName({ vi: r.name_vi, en: r.name_en }, q.locale ?? 'vi', null, r.name), type: r.type as OrganizationType, isActive: r.active,
			parentOrganizationId: r.parent ?? null, code: r.code, nameVi: r.name_vi, nameEn: r.name_en, facultyId: r.faculty_id, version: r.version,
			updatedAt: r.updated_at?.toISOString()
		})), totalItems: Number(total.rows[0].n) };
	}
}
