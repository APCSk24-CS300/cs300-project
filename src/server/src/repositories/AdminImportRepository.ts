import type { Pool, PoolClient } from 'pg';
import type {
	AdminImportStore, CancelOutcome, ConfirmOutcome, ImportImpact, ImportResource, ImportResult, ImportRow, ImportSession, NewImportSession,
	PreparedImport
} from '../types/AdminImport.ts';
import type { ChangeContext } from '../types/AdminUser.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';
import { PermissionRefused } from './AccountPermissionRepository.ts';
import type { AdminUserRepository } from './AdminUserRepository.ts';
import type { AdminConfigRepository } from './AdminConfigRepository.ts';

type Queryable = Pick<PoolClient, 'query'>;

interface SessionRow {
	import_id: string,
	resource: ImportResource,
	status: 'validated' | 'confirmed' | 'cancelled' | 'expired',
	file_name: string,
	total_rows: number,
	valid_rows: number,
	invalid_rows: number,
	rows: ImportRow[],
	impact: ImportImpact,
	result: ImportResult | null,
	created_by_user_id: string,
	created_at: Date,
	expires_at: Date
}

/** "expired" is not stored: a validated session past its expiry reads as expired. */
const SELECT = `
	SELECT import_id::text AS import_id, resource,
	       CASE WHEN status = 'validated' AND expires_at <= CURRENT_TIMESTAMP THEN 'expired' ELSE status END AS status,
	       file_name, total_rows, valid_rows, invalid_rows, rows, impact, result, created_by_user_id, created_at, expires_at
	FROM "ImportSession"`;

const toSession = (r: SessionRow): ImportSession & { createdByUserId: string } => ({
	id: r.import_id, resource: r.resource, status: r.status, fileName: r.file_name, totalRows: r.total_rows, validRows: r.valid_rows,
	invalidRows: r.invalid_rows, rows: r.rows, result: r.result, impact: r.impact, createdAt: r.created_at.toISOString(),
	expiresAt: r.expires_at.toISOString(), createdByUserId: r.created_by_user_id
});

const isUniqueViolation = (err: unknown) => typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
/** Thrown inside the confirm transaction so everything applied so far is rolled back. */
class RowConflict extends Error {
	readonly rowNumbers: number[];
	constructor(rowNumbers: number[]) {
		super('An import row no longer applies');
		this.rowNumbers = rowNumbers;
	}
}

const WHOLE_UUID = /^[0-9a-fA-F-]{36}$/;

/**
 * <code>AdminImportStore</code> over "ImportSession". Validation writes only the session. Confirm locks the session row,
 * applies every valid row through the user repository's in-transaction methods (each writes its own audit entry), adds one
 * <code>import.confirm</code> summary entry and stores the result, all in one transaction: either every row is applied or none.
 */
export class AdminImportRepository implements AdminImportStore {
	private readonly pool: Pool;
	private readonly users: AdminUserRepository;
	private readonly config: AdminConfigRepository | null;

	constructor(pool: Pool, users: AdminUserRepository, config: AdminConfigRepository | null = null) {
		this.pool = pool;
		this.users = users;
		this.config = config;
	}

	async create(input: NewImportSession): Promise<ImportSession> {
		const valid = input.rows.filter(r => r.status === 'valid').length;
		const { rows } = await this.pool.query<{ import_id: string }>(
			`INSERT INTO "ImportSession" (resource, file_name, total_rows, valid_rows, invalid_rows, rows, impact, created_by_user_id, expires_at)
			 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9) RETURNING import_id::text AS import_id`,
			[input.resource, input.fileName, input.rows.length, valid, input.rows.length - valid, JSON.stringify(input.rows), JSON.stringify(input.impact),
				input.createdByUserId, input.expiresAt]);
		const { createdByUserId: _creator, ...session } = (await this.get(rows[0].import_id))!;
		return session;
	}

	async get(id: string) {
		if (!WHOLE_UUID.test(id)) return null;
		const { rows } = await this.pool.query<SessionRow>(`${SELECT} WHERE import_id = $1::uuid`, [id]);
		return rows[0] ? toSession(rows[0]) : null;
	}

	async cancel(id: string): Promise<CancelOutcome> {
		if (!WHOLE_UUID.test(id)) return { kind: 'not_found' };
		return withTransaction(this.pool, async (client): Promise<CancelOutcome> => {
			const { rows } = await client.query<{ status: string }>(`SELECT status FROM "ImportSession" WHERE import_id = $1::uuid FOR UPDATE`, [id]);
			if (!rows[0]) return { kind: 'not_found' };
			if (rows[0].status === 'confirmed') return { kind: 'confirmed' };
			await client.query(`UPDATE "ImportSession" SET status = 'cancelled', version = version + 1 WHERE import_id = $1::uuid`, [id]);
			return { kind: 'ok' };
		});
	}

	private async loadLocked(client: Queryable, id: string) {
		const { rows } = await client.query<SessionRow>(`${SELECT} WHERE import_id = $1::uuid FOR UPDATE`, [id]);
		return rows[0] ? toSession(rows[0]) : null;
	}

	async confirm(id: string, prepared: PreparedImport, ctx: ChangeContext): Promise<ConfirmOutcome> {
		if (!WHOLE_UUID.test(id)) return { kind: 'not_found' };
		try {
			return await withTransaction(this.pool, async (client): Promise<ConfirmOutcome> => {
				const session = await this.loadLocked(client, id);
				if (!session) return { kind: 'not_found' };
				if (session.status === 'confirmed') return { kind: 'ok', session, applied: false };
				if (session.status === 'cancelled') return { kind: 'cancelled' };
				if (session.status === 'expired') return { kind: 'expired' };

				const rowCtx: ChangeContext = { actorUserId: ctx.actorUserId, reason: `import ${id}` };
				let created = 0;
				let updated = 0;
				if (prepared.kind === 'users') {
					for (const item of prepared.creates) {
						const result = await this.users.createIn(client, item.input, rowCtx);
						if (result.kind !== 'ok') throw new RowConflict([item.rowNumber]);
						created += 1;
					}
				} else if (prepared.kind === 'activity-categories') {
					for (const item of prepared.rows) {
						const outcome = await this.config!.applyCategoryRowIn(client, item, rowCtx);
						if (outcome === 'conflict') throw new RowConflict([item.rowNumber]);
						if (outcome === 'created') created += 1;
						else if (outcome === 'updated') updated += 1;
					}
				} else if (prepared.kind === 'score-criteria') {
					for (const item of prepared.rows) {
						const outcome = await this.config!.applyCriterionRowIn(client, item, rowCtx);
						if (outcome === 'conflict') throw new RowConflict([item.rowNumber]);
						if (outcome === 'created') created += 1;
						else updated += 1;
					}
				} else {
					for (const item of prepared.changes) {
						const result = await this.users.changeRoleIn(client, item.userId, item.role, null, rowCtx);
						if (result.kind !== 'ok') throw new RowConflict([item.rowNumber]);
						updated += 1;
					}
				}
				const result: ImportResult = { created, updated, skipped: session.totalRows - created - updated };
				await client.query(`UPDATE "ImportSession" SET status = 'confirmed', result = $2::jsonb, version = version + 1 WHERE import_id = $1::uuid`, [id, JSON.stringify(result)]);
				await writeAudit(client, {
					actorUserId: ctx.actorUserId, entityType: 'ImportSession', entityId: id, action: 'import.confirm', reason: `Confirmed import of ${session.fileName}`,
					after: { resource: session.resource, ...result }
				});
				const confirmed = (await this.loadLocked(client, id))!;
				return { kind: 'ok', session: confirmed, applied: true };
			});
		} catch (err) {
			// A row no longer applies, or another request created the same account first: the transaction rolled back, nothing was applied.
			if (err instanceof RowConflict) return { kind: 'changed', rowNumbers: err.rowNumbers };
			if (err instanceof PermissionRefused) return { kind: 'changed', rowNumbers: [] };
			if (isUniqueViolation(err)) return { kind: 'changed', rowNumbers: [] };
			throw err;
		}
	}
}
