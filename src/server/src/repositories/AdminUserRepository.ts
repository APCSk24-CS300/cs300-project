import type { Pool, PoolClient } from 'pg';
import type {
	AdminUser, AdminUserStore, ChangeContext, CreateUserInput, FacultySummary, ImportUserInfo, RoleCode, UpdateUserPatch, UserChange, UserFilters
} from '../types/AdminUser.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';

type Queryable = Pick<PoolClient, 'query'>;

interface UserRow {
	user_id: string,
	email: string,
	full_name: string,
	phone_number: string | null,
	is_active: boolean | null,
	created_at: Date,
	version: number,
	role: RoleCode | null,
	faculty_id: string | null,
	faculty_code: string | null,
	faculty_name: string | null,
	permissions?: string[] | null,
	total?: string
}

const SORT_COLUMNS: Record<UserFilters['sortBy'], string> = {
	createdAt: 'u.created_at',
	fullName: 'lower(u.full_name)',
	email: 'lower(u.email)'
};

const SELECT = `
	SELECT u.user_id, u.email, u.full_name, u.phone_number, u.is_active, u.created_at, u.version,
	       r.code AS role, s.faculty_id, f.code AS faculty_code, f.name AS faculty_name`;
const FROM = `
	FROM "User" u
	LEFT JOIN "UserRole" ur ON ur.user_id = u.user_id
	LEFT JOIN "Role" r ON r.role_id = ur.role_id
	LEFT JOIN "Student" s ON s.user_id = u.user_id
	LEFT JOIN "Faculty" f ON f.faculty_id = s.faculty_id`;
const PERMISSIONS = `,
	ARRAY(SELECT DISTINCT p.code FROM "RolePermission" rp JOIN "Permission" p ON p.permission_id = rp.permission_id
	      WHERE rp.role_id = ur.role_id ORDER BY p.code) AS permissions`;

function toUser(row: UserRow): AdminUser {
	return {
		id: row.user_id,
		email: row.email,
		fullName: row.full_name,
		phoneNumber: row.phone_number,
		status: row.is_active === false ? 'inactive' : 'active',
		studentNumber: row.role === 'student' ? row.user_id : null,
		faculty: row.faculty_id ? { id: row.faculty_id, code: row.faculty_code ?? '', name: row.faculty_name ?? '' } : null,
		role: row.role,
		...(row.permissions ? { permissions: row.permissions } : {}),
		createdAt: row.created_at.toISOString(),
		version: row.version
	};
}

/** Postgres unique_violation: a duplicate email or id raced with another request. */
function uniqueViolation(err: unknown): string | null {
	if (typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505') {
		return String((err as { constraint?: unknown }).constraint ?? '');
	}
	return null;
}

/** Escapes LIKE wildcards in a search term (used with <code>ESCAPE '\'</code>). */
function likePattern(term: string): string {
	return `%${term.replace(/[\\%_]/g, c => '\\' + c)}%`;
}

/** The year a student enrolled, read from the first two digits of a student number such as 23127001, else the current year. */
function enrollmentYear(studentNumber: string): number {
	const m = /^(\d{2})/.exec(studentNumber);
	return m && Number(m[1]) >= 10 ? 2000 + Number(m[1]) : new Date().getFullYear();
}

/**
 * <code>AdminUserStore</code> over "User", "UserRole", "Role", "Student", "Manager", "Administrator" and "Faculty"
 * (src/db/schema.sql + src/db/admin_schema.sql). Each write and its "AuditLog" row commit or roll back together
 * (BR-ADM-03, BR-ADM-10). Changes that could remove an administrator first lock all administrator rows in a fixed order,
 * so two administrators cannot demote each other at the same time.
 *
 * @example <caption>Usage</caption>
 * const store = new AdminUserRepository(DbConnection.pool);
 * const { items, total } = await store.list({ sortBy: 'createdAt', sortOrder: 'desc' }, 1, 10);
 */
export class AdminUserRepository implements AdminUserStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async list(filters: UserFilters, page: number, limit: number): Promise<{ items: AdminUser[], total: number }> {
		const where: string[] = [];
		const params: unknown[] = [];
		const bind = (value: unknown): string => { params.push(value); return `$${params.length}`; };
		if (filters.search) {
			const p = bind(likePattern(filters.search));
			where.push(`(u.full_name ILIKE ${p} ESCAPE '\\' OR u.email ILIKE ${p} ESCAPE '\\' OR u.user_id ILIKE ${p} ESCAPE '\\')`);
		}
		if (filters.role) where.push(`r.code = ${bind(filters.role)}`);
		if (filters.status === 'active') where.push('u.is_active IS NOT FALSE');
		if (filters.status === 'inactive') where.push('u.is_active = FALSE');
		if (filters.facultyId) where.push(`s.faculty_id = ${bind(filters.facultyId)}`);
		const order = `${SORT_COLUMNS[filters.sortBy]} ${filters.sortOrder === 'asc' ? 'ASC' : 'DESC'}, u.user_id`;
		const limitP = bind(limit);
		const offsetP = bind((page - 1) * limit);
		const { rows } = await this.pool.query<UserRow>(
			`${SELECT}, COUNT(*) OVER() AS total ${FROM}
			 ${where.length > 0 ? 'WHERE ' + where.join(' AND ') : ''}
			 ORDER BY ${order} LIMIT ${limitP} OFFSET ${offsetP}`, params);
		let total = rows.length > 0 ? Number(rows[0].total) : 0;
		if (rows.length === 0 && page > 1) {
			// A page past the end: still report the real total.
			const count = await this.pool.query<{ n: string }>(
				`SELECT COUNT(*) AS n ${FROM} ${where.length > 0 ? 'WHERE ' + where.join(' AND ') : ''}`, params.slice(0, params.length - 2));
			total = Number(count.rows[0].n);
		}
		return { items: rows.map(toUser), total };
	}

	private async load(client: Queryable, id: string, lock = false): Promise<AdminUser | null> {
		const { rows } = await client.query<UserRow>(
			`${SELECT}${PERMISSIONS} ${FROM} WHERE u.user_id = $1${lock ? ' FOR UPDATE OF u' : ''}`, [id]);
		return rows[0] ? toUser(rows[0]) : null;
	}

	get(id: string): Promise<AdminUser | null> {
		return this.load(this.pool, id);
	}

	async listFaculties(): Promise<FacultySummary[]> {
		const { rows } = await this.pool.query<{ id: string, code: string, name: string }>(
			`SELECT faculty_id AS id, code, name FROM "Faculty" ORDER BY name, faculty_id`);
		return rows.map(r => ({ id: r.id, code: r.code, name: r.name }));
	}

	async create(input: CreateUserInput, ctx: ChangeContext): Promise<UserChange> {
		try {
			return await withTransaction(this.pool, client => this.createIn(client, input, ctx));
		} catch (err) {
			const constraint = uniqueViolation(err);
			if (constraint !== null) return { kind: 'duplicate', field: constraint.includes('email') ? 'email' : 'studentNumber' };
			throw err;
		}
	}

	/** Creates the account inside the caller's transaction (also used by the user import). */
	async createIn(client: Queryable, input: CreateUserInput, ctx: ChangeContext): Promise<UserChange> {
		const email = await client.query(`SELECT 1 FROM "User" WHERE lower(email) = lower($1)`, [input.email]);
		if (email.rows.length > 0) return { kind: 'duplicate', field: 'email' };
		const id = await client.query(`SELECT 1 FROM "User" WHERE user_id = $1`, [input.id]);
		if (id.rows.length > 0) return { kind: 'duplicate', field: 'studentNumber' };
		if (input.role === 'student') {
			const faculty = await client.query(`SELECT 1 FROM "Faculty" WHERE faculty_id = $1`, [input.facultyId]);
			if (faculty.rows.length === 0) return { kind: 'unknown_faculty' };
		}
		await client.query(
			`INSERT INTO "User" (user_id, is_active, email, phone_number, password_hash, full_name, must_change_password)
			 VALUES ($1, TRUE, $2, $3, $4, $5, TRUE)`,
			[input.id, input.email, input.phoneNumber, input.passwordHash, input.fullName]);
		await client.query(
			`INSERT INTO "UserRole" (user_id, role_id, granted_by_user_id)
			 SELECT $1, role_id, $3 FROM "Role" WHERE code = $2`, [input.id, input.role, ctx.actorUserId]);
		await this.ensureProfileRow(client, input.id, input.role, input.facultyId, input.studentNumber);
		await writeAudit(client, {
			actorUserId: ctx.actorUserId, entityType: 'User', entityId: input.id, action: 'user.create', reason: ctx.reason,
			after: { id: input.id, email: input.email, fullName: input.fullName, role: input.role, facultyId: input.role === 'student' ? input.facultyId : null }
		});
		return { kind: 'ok', user: (await this.load(client, input.id))! };
	}

	/** Makes sure the student, manager or administrator row of the new role exists (the table of the old role is left alone). */
	private async ensureProfileRow(client: Queryable, id: string, role: RoleCode, facultyId: string | null, studentNumber: string | null): Promise<boolean> {
		if (role === 'student') {
			const existing = await client.query(`SELECT 1 FROM "Student" WHERE user_id = $1`, [id]);
			if (existing.rows.length > 0) return true;
			if (!facultyId) return false;
			await client.query(`INSERT INTO "Student" (user_id, faculty_id, enrollment_year) VALUES ($1, $2, $3)`, [id, facultyId, enrollmentYear(studentNumber ?? id)]);
			return true;
		}
		const table = role === 'manager' ? '"Manager"' : '"Administrator"';
		await client.query(`INSERT INTO ${table} (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
		return true;
	}

	async update(id: string, patch: UpdateUserPatch, version: number | null, ctx: ChangeContext): Promise<UserChange> {
		return withTransaction(this.pool, async (client): Promise<UserChange> => {
			const current = await this.load(client, id, true);
			if (!current) return { kind: 'not_found' };
			if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
			const sets: string[] = [];
			const params: unknown[] = [id];
			if (patch.fullName !== undefined) { params.push(patch.fullName); sets.push(`full_name = $${params.length}`); }
			if (patch.phoneNumber !== undefined) { params.push(patch.phoneNumber); sets.push(`phone_number = $${params.length}`); }
			await client.query(`UPDATE "User" SET ${sets.join(', ')}, version = version + 1 WHERE user_id = $1`, params);
			const next = (await this.load(client, id))!;
			await writeAudit(client, {
				actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.update', reason: ctx.reason,
				before: { fullName: current.fullName, phoneNumber: current.phoneNumber }, after: { fullName: next.fullName, phoneNumber: next.phoneNumber }
			});
			return { kind: 'ok', user: next };
		});
	}

	/** Locks every administrator row in id order, then counts the active ones. Serializes concurrent demotions. */
	private async activeAdministrators(client: Queryable): Promise<number> {
		const { rows } = await client.query<{ active: boolean | null }>(
			`SELECT u.is_active AS active
			 FROM "User" u JOIN "UserRole" ur ON ur.user_id = u.user_id JOIN "Role" r ON r.role_id = ur.role_id
			 WHERE r.code = 'administrator' ORDER BY u.user_id FOR UPDATE OF u`);
		return rows.filter(r => r.active !== false).length;
	}

	async changeRole(id: string, role: RoleCode, version: number | null, ctx: ChangeContext): Promise<UserChange> {
		return withTransaction(this.pool, client => this.changeRoleIn(client, id, role, version, ctx));
	}

	/** Replaces the single role inside the caller's transaction (also used by the user-role import). */
	async changeRoleIn(client: Queryable, id: string, role: RoleCode, version: number | null, ctx: ChangeContext): Promise<UserChange> {
		const admins = await this.activeAdministrators(client);
		const current = await this.load(client, id, true);
		if (!current) return { kind: 'not_found' };
		if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
		if (current.role === 'administrator' && current.status === 'active' && role !== 'administrator') {
			if (id === ctx.actorUserId) return { kind: 'self_protection' };
			if (admins <= 1) return { kind: 'last_administrator' };
		}
		if (current.role !== role) {
			const hasRow = await this.ensureProfileRow(client, id, role, current.faculty?.id ?? null, id);
			if (!hasRow) return { kind: 'unknown_faculty' };
			await client.query(
				`UPDATE "UserRole" SET role_id = (SELECT role_id FROM "Role" WHERE code = $2), granted_by_user_id = $3, granted_at = CURRENT_TIMESTAMP
				 WHERE user_id = $1`, [id, role, ctx.actorUserId]);
		}
		await client.query(`UPDATE "User" SET version = version + 1 WHERE user_id = $1`, [id]);
		await writeAudit(client, {
			actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.role.update', reason: ctx.reason,
			before: { role: current.role }, after: { role }
		});
		return { kind: 'ok', user: (await this.load(client, id))! };
	}

	async changeStatus(id: string, active: boolean, version: number | null, ctx: ChangeContext): Promise<UserChange> {
		return withTransaction(this.pool, async (client): Promise<UserChange> => {
			const admins = await this.activeAdministrators(client);
			const current = await this.load(client, id, true);
			if (!current) return { kind: 'not_found' };
			if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
			if (!active && current.status === 'active') {
				if (id === ctx.actorUserId) return { kind: 'self_protection' };
				if (current.role === 'administrator' && admins <= 1) return { kind: 'last_administrator' };
			}
			await client.query(`UPDATE "User" SET is_active = $2, version = version + 1 WHERE user_id = $1`, [id, active]);
			await writeAudit(client, {
				actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.status.update', reason: ctx.reason,
				before: { status: current.status }, after: { status: active ? 'active' : 'inactive' }
			});
			return { kind: 'ok', user: (await this.load(client, id))! };
		});
	}

	async findForImport(emails: string[], ids: string[]): Promise<{ users: ImportUserInfo[], activeAdministrators: number }> {
		const { rows } = await this.pool.query<{ user_id: string, email: string, role: RoleCode | null, is_active: boolean | null, faculty_id: string | null }>(
			`SELECT u.user_id, u.email, r.code AS role, u.is_active, s.faculty_id
			 FROM "User" u
			 LEFT JOIN "UserRole" ur ON ur.user_id = u.user_id
			 LEFT JOIN "Role" r ON r.role_id = ur.role_id
			 LEFT JOIN "Student" s ON s.user_id = u.user_id
			 WHERE lower(u.email) = ANY($1::text[]) OR u.user_id = ANY($2::text[])`,
			[emails.map(e => e.toLowerCase()), ids]);
		const count = await this.pool.query<{ n: string }>(
			`SELECT COUNT(*) AS n FROM "User" u JOIN "UserRole" ur ON ur.user_id = u.user_id JOIN "Role" r ON r.role_id = ur.role_id
			 WHERE r.code = 'administrator' AND u.is_active IS NOT FALSE`);
		return {
			users: rows.map(r => ({ id: r.user_id, email: r.email, role: r.role, active: r.is_active !== false, facultyId: r.faculty_id })),
			activeAdministrators: Number(count.rows[0].n)
		};
	}

	async setTemporaryPassword(id: string, passwordHash: string, ctx: ChangeContext): Promise<UserChange> {
		return withTransaction(this.pool, async (client): Promise<UserChange> => {
			const current = await this.load(client, id, true);
			if (!current) return { kind: 'not_found' };
			await client.query(
				`UPDATE "User" SET password_hash = $2, must_change_password = TRUE, version = version + 1 WHERE user_id = $1`, [id, passwordHash]);
			await writeAudit(client, {
				actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.password.reissue', reason: ctx.reason
			});
			return { kind: 'ok', user: (await this.load(client, id))! };
		});
	}
}
