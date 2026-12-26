import type { Pool, PoolClient } from 'pg';
import type { FieldError } from '../helper/adminResponses.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import type { ResolutionData } from '../services/referenceCalendar.ts';
import type {
	ChangeActor, ListFilter, ReferenceDataStore, RemoveOutcome, SimpleEntity, Values, WriteOutcome
} from '../types/ReferenceData.ts';

type Queryable = Pick<PoolClient, 'query'>;
type Kind = 'text' | 'int' | 'bool' | 'date' | 'num' | 'array';
interface Column { col: string, kind: Kind }

/** How one simple entity maps to its table (specs/011). `select` lists every API field; writes use `columns`. */
interface Descriptor {
	table: string,
	idColumn: string,
	idField: string,
	audit: string,
	columns: Record<string, Column>,
	/** Extra read-only fields, as SQL expressions over the alias `t`. */
	extra: Record<string, string>,
	joins: string,
	order: string,
	active: boolean,
	/** Counts the records that still use a row (`$1` = its id). */
	references: string,
	filters: (filter: ListFilter, bind: (v: unknown) => string) => string[]
}

const c = (col: string, kind: Kind = 'text'): Column => ({ col, kind });
const named = { code: c('code'), nameVi: c('name_vi'), nameEn: c('name_en') };

const DESCRIPTORS: Record<SimpleEntity, Descriptor> = {
	program: {
		table: 'Program', idColumn: 'program_id', idField: 'programId', audit: 'Program',
		columns: { ...named, programGroup: c('program_group'), isActive: c('is_active', 'bool') },
		extra: {}, joins: '', order: 't.code', active: true,
		references: `SELECT (SELECT count(*) FROM "Student" WHERE program_id = $1) + (SELECT count(*) FROM "ActivityEligibleProgram" WHERE program_id = $1)
			+ (SELECT count(*) FROM "ProgramCalendar" WHERE program_id = $1) AS n`,
		filters: () => []
	},
	academicYear: {
		table: 'AcademicYear', idColumn: 'academic_year_id', idField: 'academicYearId', audit: 'AcademicYear',
		columns: { code: c('code'), startDate: c('start_date', 'date'), endDate: c('end_date', 'date') },
		extra: {}, joins: '', order: 't.start_date DESC', active: false,
		references: `SELECT (SELECT count(*) FROM "TermCalendar" WHERE academic_year_id = $1) + (SELECT count(*) FROM "ProgramCalendar" WHERE academic_year_id = $1) AS n`,
		filters: () => []
	},
	calendar: {
		table: 'TermCalendar', idColumn: 'calendar_id', idField: 'calendarId', audit: 'TermCalendar',
		columns: { academicYearId: c('academic_year_id', 'int'), ...named, sourceNote: c('source_note'), isActive: c('is_active', 'bool') },
		extra: { academicYearCode: 'y.code' }, joins: 'JOIN "AcademicYear" y ON y.academic_year_id = t.academic_year_id',
		order: 'y.start_date DESC, t.code', active: true,
		references: 'SELECT count(*) AS n FROM "ProgramCalendar" WHERE calendar_id = $1',
		filters: (f, bind) => f.academicYearId ? [`t.academic_year_id = ${bind(Number(f.academicYearId))}`] : []
	},
	campus: {
		table: 'Campus', idColumn: 'campus_id', idField: 'campusId', audit: 'Campus',
		columns: { ...named, address: c('address'), mapUrl: c('map_url'), latitude: c('latitude', 'num'), longitude: c('longitude', 'num'),
			aliases: c('aliases', 'array'), isActive: c('is_active', 'bool') },
		extra: {}, joins: '', order: 't.code', active: true,
		references: 'SELECT count(*) AS n FROM "Building" WHERE campus_id = $1',
		filters: () => []
	},
	building: {
		table: 'Building', idColumn: 'building_id', idField: 'buildingId', audit: 'Building',
		columns: { campusId: c('campus_id', 'int'), ...named, isActive: c('is_active', 'bool') },
		extra: {}, joins: '', order: 't.campus_id, t.code', active: true,
		references: 'SELECT count(*) AS n FROM "Room" WHERE building_id = $1',
		filters: (f, bind) => f.campusId ? [`t.campus_id = ${bind(Number(f.campusId))}`] : []
	},
	room: {
		table: 'Room', idColumn: 'room_id', idField: 'roomId', audit: 'Room',
		columns: { buildingId: c('building_id', 'int'), ...named, floor: c('floor'), type: c('type'), capacity: c('capacity', 'int'), accessible: c('accessible', 'bool'), isActive: c('is_active', 'bool') },
		extra: { campusId: 'b.campus_id::text' }, joins: 'JOIN "Building" b ON b.building_id = t.building_id', order: 'b.campus_id, b.code, t.code', active: true,
		references: 'SELECT count(*) AS n FROM "ActivitySchedule" WHERE room_id = $1',
		filters: (f, bind) => [
			...(f.buildingId ? [`t.building_id = ${bind(Number(f.buildingId))}`] : []),
			...(f.campusId ? [`b.campus_id = ${bind(Number(f.campusId))}`] : []),
			...(f.search ? [`(public.reference_fold(t.code || ' ' || t.name_vi || ' ' || t.name_en) LIKE '%' || public.reference_fold(${bind(f.search)}) || '%')`] : [])
		]
	},
	organization: {
		table: 'Organization', idColumn: 'organization_id', idField: 'id', audit: 'Organization',
		columns: { name: c('name'), ...named, type: c('type'), parentOrganizationId: c('parent_organization_id', 'int'), facultyId: c('faculty_id'), isActive: c('is_active', 'bool') },
		extra: {}, joins: '', order: 'lower(t.name), t.organization_id', active: true,
		references: `SELECT (SELECT count(*) FROM "Activity" WHERE organization_id = $1) + (SELECT count(*) FROM "OrganizationMember" WHERE organization_id = $1)
			+ (SELECT count(*) FROM "Organization" WHERE parent_organization_id = $1) AS n`,
		filters: () => []
	}
};

const selectList = (d: Descriptor): string => [
	`t.${d.idColumn}::text AS "${d.idField}"`,
	...Object.entries(d.columns).map(([field, col]) => {
		const expr = col.kind === 'date' ? `to_char(t.${col.col}, 'YYYY-MM-DD')`
			: col.kind === 'num' ? `t.${col.col}::float8`
			: col.kind === 'int' && field.endsWith('Id') ? `t.${col.col}::text` : `t.${col.col}`;
		return `${expr} AS "${field}"`;
	}),
	...Object.entries(d.extra).map(([field, expr]) => `${expr} AS "${field}"`),
	't.version', `to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "updatedAt"`, 't.updated_by AS "updatedBy"'
].join(', ');

/** The database value of an API value. */
const toDb = (col: Column, value: unknown): unknown => {
	if (value === null || value === undefined) return null;
	if (col.kind === 'int') return Number(value);
	return value;
};

const CONSTRAINT_FIELDS: Record<string, { field: string, code: string }> = {
	program_calendar_unique: { field: 'facultyId', code: 'DUPLICATE_MAPPING' },
	organization_faculty_unique: { field: 'facultyId', code: 'FACULTY_ALREADY_LINKED' },
	organization_code_unique: { field: 'code', code: 'DUPLICATE_VALUE' },
	term_code_per_calendar: { field: 'code', code: 'DUPLICATE_VALUE' },
	term_order_per_calendar: { field: 'order', code: 'DUPLICATE_VALUE' },
	building_code_per_campus: { field: 'code', code: 'DUPLICATE_VALUE' },
	room_code_per_building: { field: 'code', code: 'DUPLICATE_VALUE' },
	program_calendar_same_year: { field: 'calendarId', code: 'CALENDAR_YEAR_MISMATCH' },
	organization_faculty_link_type: { field: 'facultyId', code: 'FACULTY_LINK_TYPE' }
};
const RULE_FIELDS: Record<string, string> = {
	TERM_OVERLAP: 'startDate', TERM_OUTSIDE_YEAR: 'startDate', TOO_MANY_REGULAR_TERMS: 'terms', TOO_MANY_SUMMER_TERMS: 'terms',
	ORGANIZATION_CYCLE: 'parentOrganizationId', ORGANIZATION_TOO_DEEP: 'parentOrganizationId'
};

/** A database error mapped to the contract outcome, or the error rethrown when it is not a data problem. */
function mapError<T>(err: unknown): WriteOutcome<T> {
	const e = err as { code?: string, constraint?: string, message?: string, column?: string };
	if (e.code === '23505') {
		const known = e.constraint ? CONSTRAINT_FIELDS[e.constraint] : undefined;
		if (known && known.code !== 'DUPLICATE_VALUE') return { kind: 'invalid', errors: [{ field: known.field, code: known.code, message: 'Already used' }] };
		return { kind: 'duplicate', field: known?.field ?? 'code' };
	}
	if (e.code === '23514' || e.code === '23503' || e.code === '23502' || e.code === '22P02') {
		const rule = /^([A-Z_]+):/.exec(e.message ?? '')?.[1];
		if (rule && RULE_FIELDS[rule]) return { kind: 'invalid', errors: [{ field: RULE_FIELDS[rule], code: rule, message: e.message!.slice(rule.length + 1).trim() }] };
		const known = e.constraint ? CONSTRAINT_FIELDS[e.constraint] : undefined;
		if (known) return { kind: 'invalid', errors: [{ field: known.field, code: known.code, message: 'Not allowed' }] };
		const field = e.code === '23503' ? 'reference' : e.column ?? 'value';
		return { kind: 'invalid', errors: [{ field, code: e.code === '23503' ? 'UNKNOWN_REFERENCE' : 'INVALID_VALUE', message: e.code === '23503' ? 'A referenced item does not exist' : 'Not allowed' }] };
	}
	throw err;
}

const TERM_COLUMNS: Record<string, Column> = {
	code: c('code'), order: c('term_order', 'int'), type: c('type'), nameVi: c('name_vi'), nameEn: c('name_en'), aliases: c('aliases', 'array'),
	startDate: c('start_date', 'date'), endDate: c('end_date', 'date'), endDateConfirmed: c('end_date_confirmed', 'bool'), conductEvaluated: c('conduct_evaluated', 'bool')
};
const TERM_SELECT = `t.term_id::text AS "termId", t.calendar_id::text AS "calendarId", t.code, t.term_order AS "order", t.type, t.name_vi AS "nameVi",
	t.name_en AS "nameEn", t.aliases, to_char(t.start_date, 'YYYY-MM-DD') AS "startDate", to_char(t.end_date, 'YYYY-MM-DD') AS "endDate",
	t.end_date_confirmed AS "endDateConfirmed", t.conduct_evaluated AS "conductEvaluated", t.version,
	to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "updatedAt", t.updated_by AS "updatedBy"`;
const MAPPING_SELECT = `m.program_calendar_id::text AS "programCalendarId", m.program_id::text AS "programId", p.code AS "programCode",
	m.academic_year_id::text AS "academicYearId", m.faculty_id AS "facultyId", f.name AS "facultyName", m.calendar_id::text AS "calendarId",
	c.code AS "calendarCode", c.is_active AS "calendarActive", m.version,
	to_char(m.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "updatedAt", m.updated_by AS "updatedBy"
	FROM "ProgramCalendar" m JOIN "Program" p ON p.program_id = m.program_id JOIN "TermCalendar" c ON c.calendar_id = m.calendar_id
	LEFT JOIN "Faculty" f ON f.faculty_id = m.faculty_id`;

const isId = (v: string): boolean => /^[1-9][0-9]{0,17}$/.test(v);

/**
 * PostgreSQL store of the admin reference data (specs/011). Every write runs in one transaction with its audit row
 * (<code>reference.&lt;entity&gt;.create|update|remove</code>); updates are versioned (If-Match). Rule violations
 * raised by the database (deferred calendar rules, organization tree) come back as field errors.
 */
export class ReferenceDataRepository implements ReferenceDataStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async list(entity: SimpleEntity, filter: ListFilter): Promise<Values[]> {
		const d = DESCRIPTORS[entity];
		const params: unknown[] = [];
		const bind = (v: unknown) => { params.push(v); return `$${params.length}`; };
		const where = [...d.filters(filter, bind), ...(d.active && !filter.includeInactive ? ['t.is_active'] : [])];
		const { rows } = await this.pool.query(`SELECT ${selectList(d)} FROM "${d.table}" t ${d.joins} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${d.order}`, params);
		return rows;
	}

	async get(entity: SimpleEntity, id: string, db: Queryable = this.pool): Promise<Values | null> {
		if (!isId(id)) return null;
		const d = DESCRIPTORS[entity];
		const { rows } = await db.query(`SELECT ${selectList(d)} FROM "${d.table}" t ${d.joins} WHERE t.${d.idColumn} = $1`, [Number(id)]);
		return rows[0] ?? null;
	}

	async create(entity: SimpleEntity, values: Values, actor: ChangeActor): Promise<WriteOutcome<Values>> {
		const d = DESCRIPTORS[entity];
		try {
			return await withTransaction(this.pool, async client => {
				const fields = Object.keys(values).filter(f => d.columns[f]);
				const cols = [...fields.map(f => d.columns[f].col), 'updated_by'];
				const params = [...fields.map(f => toDb(d.columns[f], values[f])), actor.actorUserId];
				const { rows } = await client.query<{ id: string }>(
					`INSERT INTO "${d.table}" (${cols.join(', ')}) VALUES (${params.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING ${d.idColumn}::text AS id`, params);
				const row = (await this.get(entity, rows[0].id, client))!;
				await writeAudit(client, { actorUserId: actor.actorUserId, entityType: d.audit, entityId: rows[0].id, action: `reference.${entity}.create`, after: row });
				return { kind: 'ok' as const, row };
			});
		} catch (err) {
			return mapError(err);
		}
	}

	async update(entity: SimpleEntity, id: string, values: Values, version: number | null, actor: ChangeActor): Promise<WriteOutcome<Values>> {
		if (!isId(id)) return { kind: 'not_found' };
		const d = DESCRIPTORS[entity];
		try {
			return await withTransaction(this.pool, async client => {
				const before = await this.lock(client, d, id);
				if (!before) return { kind: 'not_found' as const };
				if (version !== null && Number(before.version) !== version) return { kind: 'precondition_failed' as const, current: before };
				const fields = Object.keys(values).filter(f => d.columns[f]);
				const params: unknown[] = [Number(id), actor.actorUserId];
				const sets = fields.map(f => { params.push(toDb(d.columns[f], values[f])); return `${d.columns[f].col} = $${params.length}`; });
				await client.query(`UPDATE "${d.table}" SET ${[...sets, 'version = version + 1', 'updated_at = CURRENT_TIMESTAMP', 'updated_by = $2'].join(', ')}
					WHERE ${d.idColumn} = $1`, params);
				const row = (await this.get(entity, id, client))!;
				await writeAudit(client, { actorUserId: actor.actorUserId, entityType: d.audit, entityId: id, action: `reference.${entity}.update`, before, after: row });
				return { kind: 'ok' as const, row };
			});
		} catch (err) {
			return mapError(err);
		}
	}

	async remove(entity: SimpleEntity, id: string, version: number | null, actor: ChangeActor): Promise<RemoveOutcome> {
		if (!isId(id)) return { kind: 'not_found' };
		const d = DESCRIPTORS[entity];
		return withTransaction(this.pool, async client => {
			const before = await this.lock(client, d, id);
			if (!before) return { kind: 'not_found' as const };
			if (version !== null && Number(before.version) !== version) return { kind: 'precondition_failed' as const, current: before };
			const references = Number((await client.query<{ n: string }>(d.references, [Number(id)])).rows[0].n);
			if (references > 0 && !d.active) return { kind: 'in_use' as const, references };
			if (references === 0) {
				await client.query(`DELETE FROM "${d.table}" WHERE ${d.idColumn} = $1`, [Number(id)]);
				await writeAudit(client, { actorUserId: actor.actorUserId, entityType: d.audit, entityId: id, action: `reference.${entity}.remove`, before });
				return { kind: 'ok' as const, removal: { outcome: 'deleted' as const, references: 0 } };
			}
			await client.query(`UPDATE "${d.table}" SET is_active = FALSE, version = version + 1, updated_at = CURRENT_TIMESTAMP, updated_by = $2 WHERE ${d.idColumn} = $1`,
				[Number(id), actor.actorUserId]);
			await writeAudit(client, { actorUserId: actor.actorUserId, entityType: d.audit, entityId: id, action: `reference.${entity}.deactivate`, before, after: { isActive: false, references } });
			return { kind: 'ok' as const, removal: { outcome: 'deactivated' as const, references } };
		});
	}

	private async lock(client: Queryable, d: Descriptor, id: string): Promise<Values | null> {
		const { rows } = await client.query(`SELECT ${selectList(d)} FROM "${d.table}" t ${d.joins} WHERE t.${d.idColumn} = $1 FOR UPDATE OF t`, [Number(id)]);
		return rows[0] ?? null;
	}

	// -------------------------------------------------------------------------------------------------------------
	// Terms: written one at a time or with their calendar; the deferred rules run at COMMIT.
	// -------------------------------------------------------------------------------------------------------------
	async termsOf(calendarId: string): Promise<Values[]> {
		if (!isId(calendarId)) return [];
		const { rows } = await this.pool.query(`SELECT ${TERM_SELECT} FROM "Term" t WHERE t.calendar_id = $1 ORDER BY t.term_order`, [Number(calendarId)]);
		return rows;
	}

	async getTerm(termId: string): Promise<Values | null> {
		if (!isId(termId)) return null;
		const { rows } = await this.pool.query(`SELECT ${TERM_SELECT} FROM "Term" t WHERE t.term_id = $1`, [Number(termId)]);
		return rows[0] ?? null;
	}

	private async insertTerm(client: Queryable, calendarId: string, term: Values, actor: ChangeActor): Promise<string> {
		const fields = Object.keys(term).filter(f => TERM_COLUMNS[f]);
		const params: unknown[] = [Number(calendarId), actor.actorUserId, ...fields.map(f => toDb(TERM_COLUMNS[f], term[f]))];
		const { rows } = await client.query<{ id: string }>(
			`INSERT INTO "Term" (calendar_id, updated_by, ${fields.map(f => TERM_COLUMNS[f].col).join(', ')})
			 VALUES ($1, $2, ${fields.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING term_id::text AS id`, params);
		return rows[0].id;
	}

	async createCalendarWithTerms(values: Values, terms: Values[], actor: ChangeActor): Promise<WriteOutcome<Values>> {
		const d = DESCRIPTORS.calendar;
		try {
			return await withTransaction(this.pool, async client => {
				const fields = Object.keys(values).filter(f => d.columns[f]);
				const params = [...fields.map(f => toDb(d.columns[f], values[f])), actor.actorUserId];
				const { rows } = await client.query<{ id: string }>(
					`INSERT INTO "TermCalendar" (${[...fields.map(f => d.columns[f].col), 'updated_by'].join(', ')})
					 VALUES (${params.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING calendar_id::text AS id`, params);
				for (const term of terms) await this.insertTerm(client, rows[0].id, term, actor);
				const row = (await this.get('calendar', rows[0].id, client))!;
				await writeAudit(client, { actorUserId: actor.actorUserId, entityType: 'TermCalendar', entityId: rows[0].id, action: 'reference.calendar.create', after: { ...row, terms } });
				return { kind: 'ok' as const, row };
			});
		} catch (err) {
			return mapError(err);
		}
	}

	async createTerm(values: Values, actor: ChangeActor): Promise<WriteOutcome<Values>> {
		try {
			return await withTransaction(this.pool, async client => {
				const id = await this.insertTerm(client, String(values.calendarId), values, actor);
				const { rows } = await client.query(`SELECT ${TERM_SELECT} FROM "Term" t WHERE t.term_id = $1`, [Number(id)]);
				await writeAudit(client, { actorUserId: actor.actorUserId, entityType: 'Term', entityId: id, action: 'reference.term.create', after: rows[0] });
				return { kind: 'ok' as const, row: rows[0] };
			});
		} catch (err) {
			return mapError(err);
		}
	}

	async updateTerm(termId: string, values: Values, version: number | null, actor: ChangeActor): Promise<WriteOutcome<Values>> {
		if (!isId(termId)) return { kind: 'not_found' };
		try {
			return await withTransaction(this.pool, async client => {
				const { rows: [before] } = await client.query(`SELECT ${TERM_SELECT} FROM "Term" t WHERE t.term_id = $1 FOR UPDATE`, [Number(termId)]);
				if (!before) return { kind: 'not_found' as const };
				if (version !== null && Number(before.version) !== version) return { kind: 'precondition_failed' as const, current: before };
				const fields = Object.keys(values).filter(f => TERM_COLUMNS[f]);
				const params: unknown[] = [Number(termId), actor.actorUserId];
				const sets = fields.map(f => { params.push(toDb(TERM_COLUMNS[f], values[f])); return `${TERM_COLUMNS[f].col} = $${params.length}`; });
				await client.query(`UPDATE "Term" SET ${[...sets, 'version = version + 1', 'updated_at = CURRENT_TIMESTAMP', 'updated_by = $2'].join(', ')} WHERE term_id = $1`, params);
				const { rows: [row] } = await client.query(`SELECT ${TERM_SELECT} FROM "Term" t WHERE t.term_id = $1`, [Number(termId)]);
				await writeAudit(client, { actorUserId: actor.actorUserId, entityType: 'Term', entityId: termId, action: 'reference.term.update', before, after: row });
				return { kind: 'ok' as const, row };
			});
		} catch (err) {
			return mapError(err);
		}
	}

	async deleteTerm(termId: string, version: number | null, actor: ChangeActor): Promise<WriteOutcome<Values>> {
		if (!isId(termId)) return { kind: 'not_found' };
		return withTransaction(this.pool, async client => {
			const { rows: [before] } = await client.query(`SELECT ${TERM_SELECT} FROM "Term" t WHERE t.term_id = $1 FOR UPDATE`, [Number(termId)]);
			if (!before) return { kind: 'not_found' as const };
			if (version !== null && Number(before.version) !== version) return { kind: 'precondition_failed' as const, current: before };
			await client.query('DELETE FROM "Term" WHERE term_id = $1', [Number(termId)]);
			await writeAudit(client, { actorUserId: actor.actorUserId, entityType: 'Term', entityId: termId, action: 'reference.term.remove', before });
			return { kind: 'ok' as const, row: before };
		});
	}

	// -------------------------------------------------------------------------------------------------------------
	// Program ↔ calendar mappings.
	// -------------------------------------------------------------------------------------------------------------
	async mappings(academicYearId: string): Promise<Values[]> {
		if (!isId(academicYearId)) return [];
		const { rows } = await this.pool.query(`SELECT ${MAPPING_SELECT} WHERE m.academic_year_id = $1 ORDER BY p.code, m.faculty_id NULLS FIRST`, [Number(academicYearId)]);
		return rows;
	}

	async getMapping(id: string, db: Queryable = this.pool): Promise<Values | null> {
		if (!isId(id)) return null;
		const { rows } = await db.query(`SELECT ${MAPPING_SELECT} WHERE m.program_calendar_id = $1`, [Number(id)]);
		return rows[0] ?? null;
	}

	async createMapping(values: Values, actor: ChangeActor): Promise<WriteOutcome<Values>> {
		try {
			return await withTransaction(this.pool, async client => {
				const { rows } = await client.query<{ id: string }>(
					`INSERT INTO "ProgramCalendar" (program_id, academic_year_id, faculty_id, calendar_id, updated_by) VALUES ($1, $2, $3, $4, $5)
					 RETURNING program_calendar_id::text AS id`,
					[Number(values.programId), Number(values.academicYearId), values.facultyId ?? null, Number(values.calendarId), actor.actorUserId]);
				const row = (await this.getMapping(rows[0].id, client))!;
				await writeAudit(client, { actorUserId: actor.actorUserId, entityType: 'ProgramCalendar', entityId: rows[0].id, action: 'reference.mapping.create', after: row });
				return { kind: 'ok' as const, row };
			});
		} catch (err) {
			return mapError(err);
		}
	}

	async updateMapping(id: string, calendarId: string, version: number | null, actor: ChangeActor): Promise<WriteOutcome<Values>> {
		if (!isId(id)) return { kind: 'not_found' };
		try {
			return await withTransaction(this.pool, async client => {
				const before = await this.getMapping(id, client);
				if (!before) return { kind: 'not_found' as const };
				if (version !== null && Number(before.version) !== version) return { kind: 'precondition_failed' as const, current: before };
				await client.query(`UPDATE "ProgramCalendar" SET calendar_id = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP, updated_by = $3
					WHERE program_calendar_id = $1`, [Number(id), Number(calendarId), actor.actorUserId]);
				const row = (await this.getMapping(id, client))!;
				await writeAudit(client, { actorUserId: actor.actorUserId, entityType: 'ProgramCalendar', entityId: id, action: 'reference.mapping.update', before, after: row });
				return { kind: 'ok' as const, row };
			});
		} catch (err) {
			return mapError(err);
		}
	}

	async deleteMapping(id: string, version: number | null, actor: ChangeActor): Promise<RemoveOutcome> {
		if (!isId(id)) return { kind: 'not_found' };
		return withTransaction(this.pool, async client => {
			const before = await this.getMapping(id, client);
			if (!before) return { kind: 'not_found' as const };
			if (version !== null && Number(before.version) !== version) return { kind: 'precondition_failed' as const, current: before };
			await client.query('DELETE FROM "ProgramCalendar" WHERE program_calendar_id = $1', [Number(id)]);
			await writeAudit(client, { actorUserId: actor.actorUserId, entityType: 'ProgramCalendar', entityId: id, action: 'reference.mapping.remove', before });
			return { kind: 'ok' as const, removal: { outcome: 'deleted' as const, references: 0 } };
		});
	}

	// -------------------------------------------------------------------------------------------------------------
	// Reads for resolution and lookups.
	// -------------------------------------------------------------------------------------------------------------
	async facultyExists(facultyId: string): Promise<boolean> {
		return (await this.pool.query('SELECT 1 FROM "Faculty" WHERE faculty_id = $1', [facultyId])).rowCount === 1;
	}

	async resolutionData(): Promise<ResolutionData & { termNames: Record<string, { nameVi: string, nameEn: string, termId: string }> }> {
		return ReferenceDataRepository.readResolutionData(this.pool);
	}

	/** Everything the term resolution needs, read in three small queries (a few calendars per year). */
	static async readResolutionData(db: Queryable): Promise<ResolutionData & { termNames: Record<string, { nameVi: string, nameEn: string, termId: string }> }> {
		const [years, calendars, terms, mappings] = await Promise.all([
			db.query<{ code: string, start_date: string, end_date: string }>(`SELECT code, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date FROM "AcademicYear"`),
			db.query<{ id: string, code: string, year: string, active: boolean }>(`SELECT c.calendar_id::text AS id, c.code, y.code AS year, c.is_active AS active
				FROM "TermCalendar" c JOIN "AcademicYear" y USING (academic_year_id)`),
			db.query(`SELECT ${TERM_SELECT} FROM "Term" t ORDER BY t.calendar_id, t.term_order`),
			db.query<{ program_id: string, year: string, faculty_id: string | null, calendar_id: string }>(`SELECT m.program_id::text AS program_id, y.code AS year,
				m.faculty_id, m.calendar_id::text AS calendar_id FROM "ProgramCalendar" m JOIN "AcademicYear" y USING (academic_year_id)`)
		]);
		const termNames: Record<string, { nameVi: string, nameEn: string, termId: string }> = {};
		for (const t of terms.rows) termNames[`${t.calendarId}/${t.code}`] = { nameVi: t.nameVi, nameEn: t.nameEn, termId: t.termId };
		return {
			years: years.rows.map(y => ({ code: y.code, startDate: y.start_date, endDate: y.end_date })),
			calendars: calendars.rows.map(cal => ({
				calendarId: cal.id, code: cal.code, academicYearCode: cal.year, isActive: cal.active,
				terms: terms.rows.filter(t => t.calendarId === cal.id).map(t => ({
					termId: t.termId, code: t.code, order: t.order, type: t.type, startDate: t.startDate, endDate: t.endDate,
					endDateConfirmed: t.endDateConfirmed, conductEvaluated: t.conductEvaluated
				}))
			})),
			mappings: mappings.rows.map(m => ({ programId: m.program_id, academicYearCode: m.year, facultyId: m.faculty_id, calendarId: m.calendar_id })),
			termNames
		};
	}

	async studentContext(userId: string): Promise<{ programId: string | null, facultyId: string | null } | null> {
		const { rows } = await this.pool.query<{ program_id: string | null, faculty_id: string | null }>(
			'SELECT program_id::text AS program_id, faculty_id FROM "Student" WHERE user_id = $1', [userId]);
		return rows[0] ? { programId: rows[0].program_id, facultyId: rows[0].faculty_id } : null;
	}

	async locations(campusId?: string): Promise<{ campuses: Values[], buildings: Values[], rooms: Values[] }> {
		const filter = campusId && isId(campusId) ? { campusId } : {};
		const [campuses, buildings, rooms] = await Promise.all([
			this.list('campus', {}), this.list('building', filter), this.list('room', filter)
		]);
		return { campuses: campusId ? campuses.filter(x => x.campusId === campusId) : campuses, buildings, rooms };
	}
}

export type { FieldError };
