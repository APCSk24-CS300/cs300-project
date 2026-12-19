import type { PoolClient } from 'pg';

type Queryable = Pick<PoolClient, 'query'>;

export interface PreviewRecord<Row, Context, Receipt> {
	import_id: string;
	status: 'validated' | 'confirmed' | 'cancelled';
	version: number;
	expires_at: Date;
	rows: Row[];
	impact: Context;
	result: { fingerprint: string; receipt: Receipt } | null;
}

export class Function7PreviewRepository<Row, Context, Receipt> {
	private readonly resource: 'attendance' | 'attendance-list' | 'non-activity-scores';

	constructor(resource: 'attendance' | 'attendance-list' | 'non-activity-scores') {
		this.resource = resource;
	}

	async create(db: Queryable, actor: string, fileName: string, expiresAt: Date, rows: Row[], context: Context, valid: number) {
		const result = await db.query<PreviewRecord<Row, Context, Receipt>>(
			`INSERT INTO "ImportSession" (resource, file_name, created_by_user_id, expires_at, rows, impact,
				total_rows, valid_rows, invalid_rows) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
			[this.resource, fileName, actor, expiresAt, JSON.stringify(rows), JSON.stringify(context), rows.length, valid, rows.length - valid]);
		return result.rows[0];
	}

	async find(db: Queryable, id: string, actor: string, lock: boolean) {
		const result = await db.query<PreviewRecord<Row, Context, Receipt>>(
			`SELECT * FROM "ImportSession" WHERE import_id = $1 AND resource = $2 AND created_by_user_id = $3
				${lock ? 'FOR UPDATE' : ''}`, [id, this.resource, actor]);
		return result.rows[0];
	}

	async repair(db: Queryable, id: string, rows: Row[], valid: number, context?: Context) {
		const result = await db.query<PreviewRecord<Row, Context, Receipt>>(
			`UPDATE "ImportSession" SET rows = $2, impact = COALESCE($4::jsonb, impact), valid_rows = $3, invalid_rows = total_rows - $3, version = version + 1
				WHERE import_id = $1 RETURNING *`, [id, JSON.stringify(rows), valid, context === undefined ? null : JSON.stringify(context)]);
		return result.rows[0];
	}

	async finish(db: Queryable, id: string, status: 'confirmed' | 'cancelled', result?: { fingerprint: string; receipt: Receipt }) {
		await db.query('UPDATE "ImportSession" SET status = $2, result = $3 WHERE import_id = $1',
			[id, status, result ? JSON.stringify(result) : null]);
	}
}
