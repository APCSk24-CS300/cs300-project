import type { Pool, PoolClient } from 'pg';
import type { ActivityDraft, ImportLookups, ManagerImportConfirm, ManagerImportRow, ManagerImportSession, ManagerImportStore } from '../types/ManagerActivity.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import type { ManagerActivityRepository } from './ManagerActivityRepository.ts';

type Queryable = Pick<PoolClient, 'query'>;

interface SessionRow {
	import_id: string, status: ManagerImportSession['status'], file_name: string, total_rows: number, valid_rows: number, invalid_rows: number,
	rows: ManagerImportRow[], result: { created: number, skipped: number } | null
}

const WHOLE_UUID = /^[0-9a-fA-F-]{36}$/;

/** A session is read with its status already turned into `expired` when the review time ran out. */
const SELECT = `
	SELECT import_id::text AS import_id,
	       CASE WHEN status = 'validated' AND expires_at <= CURRENT_TIMESTAMP THEN 'expired' ELSE status END AS status,
	       file_name, total_rows, valid_rows, invalid_rows, rows, result
	FROM "ImportSession"`;

const toSession = (r: SessionRow): ManagerImportSession => ({
	id: r.import_id, status: r.status, fileName: r.file_name, totalRows: r.total_rows, validRows: r.valid_rows, invalidRows: r.invalid_rows, rows: r.rows, result: r.result
});

/**
 * The manager's activity import over the shared "ImportSession" table (D-015). Its own SQL: the resource is always <code>activities</code> and
 * every read, cancel and confirm is filtered by the creator, so another manager (even of the same department) sees "not found". Confirm locks
 * the session row, creates every valid draft through <code>ManagerActivityRepository.createIn</code> in the same transaction, writes one audit
 * entry per activity, and marks the session confirmed: all or nothing. The administration import code and its types are not used.
 */
export class ManagerImportRepository implements ManagerImportStore {
	private readonly pool: Pool;
	private readonly activities: ManagerActivityRepository;

	constructor(pool: Pool, activities: ManagerActivityRepository) {
		this.pool = pool;
		this.activities = activities;
	}

	async lookups(managerId: string): Promise<ImportLookups> {
		const [member, orgs, categories, faculties, semesters] = await Promise.all([
			this.activities.memberOrganizationIds(managerId),
			this.pool.query<{ id: string }>('SELECT organization_id::text AS id FROM "Organization"'),
			this.pool.query<{ id: string }>('SELECT category_id::text AS id FROM "ActivityCategory" WHERE is_active = TRUE'),
			this.pool.query<{ id: string }>('SELECT faculty_id AS id FROM "Faculty"'),
			this.activities.semesters()
		]);
		return { memberOrganizationIds: member, organizationIds: orgs.rows.map(r => r.id), categoryIds: categories.rows.map(r => r.id), facultyIds: faculties.rows.map(r => r.id), semesters };
	}

	async create(input: { fileName: string, rows: ManagerImportRow[], createdByUserId: string, expiresAt: Date }): Promise<ManagerImportSession> {
		const valid = input.rows.filter(r => r.status === 'valid').length;
		const { rows } = await this.pool.query<{ import_id: string }>(
			`INSERT INTO "ImportSession" (resource, file_name, total_rows, valid_rows, invalid_rows, rows, impact, created_by_user_id, expires_at)
			 VALUES ('activities', $1, $2, $3, $4, $5::jsonb, '{}'::jsonb, $6, $7) RETURNING import_id::text AS import_id`,
			[input.fileName, input.rows.length, valid, input.rows.length - valid, JSON.stringify(input.rows), input.createdByUserId, input.expiresAt]);
		return (await this.get(rows[0]!.import_id, input.createdByUserId))!;
	}

	async get(id: string, createdByUserId: string): Promise<ManagerImportSession | null> {
		if (!WHOLE_UUID.test(id)) return null;
		const { rows } = await this.pool.query<SessionRow>(`${SELECT} WHERE import_id = $1::uuid AND resource = 'activities' AND created_by_user_id = $2`, [id, createdByUserId]);
		return rows[0] ? toSession(rows[0]) : null;
	}

	async cancel(id: string, createdByUserId: string): Promise<'ok' | 'not_found' | 'confirmed'> {
		if (!WHOLE_UUID.test(id)) return 'not_found';
		return withTransaction(this.pool, async client => {
			const { rows } = await client.query<{ status: string }>(
				`SELECT status FROM "ImportSession" WHERE import_id = $1::uuid AND resource = 'activities' AND created_by_user_id = $2 FOR UPDATE`, [id, createdByUserId]);
			if (!rows[0]) return 'not_found' as const;
			if (rows[0].status === 'confirmed') return 'confirmed' as const;
			await client.query(`UPDATE "ImportSession" SET status = 'cancelled', version = version + 1 WHERE import_id = $1::uuid`, [id]);
			return 'ok' as const;
		});
	}

	async confirm(id: string, createdByUserId: string, drafts: { rowNumber: number, draft: ActivityDraft, deadline: string | null }[]): Promise<ManagerImportConfirm> {
		if (!WHOLE_UUID.test(id)) return { kind: 'not_found' };
		return withTransaction(this.pool, async (client: Queryable & PoolClient): Promise<ManagerImportConfirm> => {
			const locked = await client.query<SessionRow>(
				`${SELECT} WHERE import_id = $1::uuid AND resource = 'activities' AND created_by_user_id = $2 FOR UPDATE`, [id, createdByUserId]);
			const session = locked.rows[0];
			if (!session) return { kind: 'not_found' };
			if (session.status === 'confirmed') return { kind: 'already_confirmed' };
			if (session.status === 'cancelled') return { kind: 'cancelled' };
			if (session.status === 'expired') return { kind: 'expired' };
			for (const row of drafts) {
				await this.activities.createIn(client, createdByUserId, row.draft, row.deadline, { action: 'activity.import_create', reason: `Imported from ${session.file_name} (import ${id}, row ${row.rowNumber})` });
			}
			const result = { created: drafts.length, skipped: session.total_rows - drafts.length };
			await client.query(`UPDATE "ImportSession" SET status = 'confirmed', result = $2::jsonb, version = version + 1 WHERE import_id = $1::uuid`, [id, JSON.stringify(result)]);
			await writeAudit(client, { actorUserId: createdByUserId, entityType: 'ImportSession', entityId: id, action: 'activity.import_confirm', reason: 'Activity import confirmed', after: result });
			const done = await client.query<SessionRow>(`${SELECT} WHERE import_id = $1::uuid`, [id]);
			return { kind: 'ok', session: toSession(done.rows[0]!) };
		});
	}
}
