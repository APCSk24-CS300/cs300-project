import type { Pool, PoolClient } from 'pg';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import type { ReferenceResource, ReferenceStore } from '../types/AdminReferenceData.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

const definitions: Record<ReferenceResource, { table: string, id: string, columns: string[], parent?: string }> = {
	programs: { table: 'Program', id: 'program_id', columns: ['code', 'name_vi', 'name_en', 'program_group', 'is_active'] },
	'academic-years': { table: 'AcademicYear', id: 'academic_year_id', columns: ['code', 'start_date', 'end_date'] },
	'term-calendars': { table: 'TermCalendar', id: 'calendar_id', columns: ['academic_year_id', 'code', 'name_vi', 'name_en', 'source_note', 'is_active'] },
	terms: { table: 'Term', id: 'term_id', columns: ['calendar_id', 'code', 'term_order', 'type', 'name_vi', 'name_en', 'aliases', 'start_date', 'end_date', 'end_date_confirmed', 'conduct_evaluated'] },
	campuses: { table: 'Campus', id: 'campus_id', columns: ['code', 'name_vi', 'name_en', 'address', 'map_url', 'latitude', 'longitude', 'aliases', 'is_active'] },
	buildings: { table: 'Building', id: 'building_id', columns: ['campus_id', 'code', 'name_vi', 'name_en', 'is_active'] },
	rooms: { table: 'Room', id: 'room_id', columns: ['building_id', 'code', 'name_vi', 'name_en', 'type', 'capacity', 'accessible', 'is_active'] },
	organizations: { table: 'Organization', id: 'organization_id', columns: ['code', 'name', 'name_vi', 'name_en', 'type', 'faculty_id', 'parent_organization_id', 'is_active'] }
};

const key = (resource: ReferenceResource, id: string) => `${definitions[resource].table}:${id}`;

function definition(resource: ReferenceResource) {
	const result = definitions[resource];
	if (!result) throw new Error('UNKNOWN_REFERENCE_RESOURCE');
	return result;
}

function selectColumns(resource: ReferenceResource): string {
	const d = definition(resource);
	return [`${d.id}::text AS id`, ...d.columns, 'version'].map((column) => {
		if (column === 'version') return 'version';
		return column;
	}).join(', ');
}

function normalize(row: Record<string, unknown>): Record<string, unknown> {
	const result: Record<string, unknown> = {};
	for (const [name, value] of Object.entries(row)) {
		const camel = name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
		result[camel] = value;
	}
	return result;
}

function ensureBody(resource: ReferenceResource, body: Record<string, unknown>): Record<string, unknown> {
	const d = definition(resource);
	const allowed = new Set(d.columns);
	const result: Record<string, unknown> = {};
	for (const [raw, value] of Object.entries(body)) {
		const snake = raw.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
		if (snake === 'version' || !allowed.has(snake)) continue;
		result[snake] = value;
	}
	if (resource === 'organizations' && !result.name && (!result.name_vi || !result.name_en)) throw new Error('NAME_REQUIRED');
	return result;
}

async function row(client: Queryable, resource: ReferenceResource, id: string): Promise<Record<string, unknown> | null> {
	const d = definition(resource);
	const result = await client.query(`SELECT ${selectColumns(resource)} FROM public."${d.table}" WHERE ${d.id} = $1`, [id]);
	return result.rows[0] ? normalize(result.rows[0]) : null;
}

export class AdminReferenceRepository implements ReferenceStore {
	private readonly pool: Pool;

	constructor(pool: Pool) { this.pool = pool; }

	async list(resource: ReferenceResource, parentId?: string): Promise<unknown[]> {
		const d = definition(resource);
		const params: unknown[] = [];
		let where = '';
		if (parentId && resource === 'buildings') { params.push(parentId); where = ` WHERE campus_id = $${params.length}`; }
		if (parentId && resource === 'rooms') { params.push(parentId); where = ` WHERE building_id = $${params.length}`; }
		const result = await this.pool.query(`SELECT ${selectColumns(resource)} FROM public."${d.table}"${where} ORDER BY ${d.id}`, params);
		return result.rows.map(normalize);
	}

	async create(resource: ReferenceResource, body: Record<string, unknown>, actorUserId: string): Promise<unknown> {
		const d = definition(resource);
		const values = ensureBody(resource, body);
		const columns = Object.keys(values);
		if (!columns.length) throw new Error('EMPTY_BODY');
		return withTransaction(this.pool, async (client) => {
			const params = columns.map((column) => values[column]);
			const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
			const created = await client.query(`INSERT INTO public."${d.table}" (${columns.join(', ')}) VALUES (${placeholders}) RETURNING ${selectColumns(resource)}`, params);
			const value = normalize(created.rows[0]);
			await writeAudit(client, { actorUserId, entityType: d.table, entityId: String(value.id), action: `reference.${resource}.create`, before: null, after: value });
			return value;
		});
	}

	async update(resource: ReferenceResource, id: string, body: Record<string, unknown>, expectedVersion: number, actorUserId: string) {
		const d = definition(resource);
		const values = ensureBody(resource, body);
		const columns = Object.keys(values);
		if (!columns.length) throw new Error('EMPTY_BODY');
		return withTransaction(this.pool, async (client) => {
			const before = await row(client, resource, id);
			if (!before) throw new Error('NOT_FOUND');
			if (Number(before.version) !== expectedVersion) throw Object.assign(new Error('PRECONDITION_FAILED'), { current: before });
			const params = columns.map((column) => values[column]);
			const assignments = columns.map((column, index) => `${column} = $${index + 1}`).join(', ');
			params.push(id, expectedVersion);
			const valueParams = [...params, actorUserId, id, expectedVersion];
			const actorPlaceholder = columns.length + 1;
			const idPlaceholder = columns.length + 2;
			const versionPlaceholder = columns.length + 3;
			const result = await client.query(`UPDATE public."${d.table}" SET ${assignments}, version = version + 1, updated_at = CURRENT_TIMESTAMP, updated_by = $${actorPlaceholder} WHERE ${d.id} = $${idPlaceholder} AND version = $${versionPlaceholder} RETURNING ${selectColumns(resource)}`, valueParams);
			if (!result.rows[0]) throw new Error('PRECONDITION_FAILED');
			const value = normalize(result.rows[0]);
			await writeAudit(client, { actorUserId, entityType: d.table, entityId: id, action: `reference.${resource}.update`, before, after: value });
			return { value, currentVersion: Number(value.version) };
		});
	}

	async remove(resource: ReferenceResource, id: string, expectedVersion: number, actorUserId: string) {
		return this.update(resource, id, { isActive: false }, expectedVersion, actorUserId);
	}
}
