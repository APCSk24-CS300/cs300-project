import type { Pool, PoolClient } from 'pg';
import type { ChangeContext } from '../types/AdminUser.ts';
import type {
	AdminConfigStore, Category, CategoryChange, CategoryPatch, ConfigImportLookups, Criterion, CriterionChange, CriterionPatch, NewCategory,
	NewCriterion, NewPolicyVersion, PolicyChange, PolicyPreview, PolicyVersion, PreparedCategoryRow, PreparedCriterionRow
} from '../types/AdminConfig.ts';
import { policyStatus, type PolicyTimes } from '../helper/policyStatus.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';

type Queryable = Pick<PoolClient, 'query'>;

interface CategoryRow { id: string, name: string, description: string | null, is_active: boolean, version: number, activity_count: string }
interface CriterionRow { id: string, code: string, name: string, description: string | null, is_active: boolean, version: number }
interface VersionRow {
	id: string, criterion_id: string, semester_id: string, activation_at: Date, activated_at: Date | null,
	weight: number, min_points: number, max_points: number, semester_cap: number, version: number, is_used: boolean
}

const WHOLE_NUMBER = /^[0-9]{1,18}$/;

const CATEGORY_SELECT = `
	SELECT c.category_id::text AS id, c.name, c.description, c.is_active, c.version,
	       (SELECT COUNT(*) FROM "Activity" a WHERE a.category_id = c.category_id) AS activity_count
	FROM "ActivityCategory" c`;

const VERSION_SELECT = `
	SELECT v.policy_version_id::text AS id, v.criterion_id::text AS criterion_id, v.semester_id::text AS semester_id, v.activation_at, v.activated_at,
	       v.weight::float8 AS weight, v.min_points::float8 AS min_points, v.max_points::float8 AS max_points, v.semester_cap::float8 AS semester_cap, v.version,
	       (EXISTS (SELECT 1 FROM "ActivityScore" s WHERE s.policy_version_id = v.policy_version_id)
	        OR EXISTS (SELECT 1 FROM "TrainingScore" t WHERE t.policy_version_id = v.policy_version_id)) AS is_used
	FROM "ScoringPolicyVersion" v`;

const toCategory = (r: CategoryRow): Category => ({
	id: r.id, name: r.name, description: r.description ?? '', isActive: r.is_active, activityCount: Number(r.activity_count), version: r.version
});

const toTimes = (r: VersionRow): PolicyTimes => ({ id: r.id, criterionId: r.criterion_id, semesterId: r.semester_id, activationAt: r.activation_at, activatedAt: r.activated_at });

function toVersion(r: VersionRow, all: VersionRow[]): PolicyVersion {
	return {
		id: r.id, criterionId: r.criterion_id, semesterId: r.semester_id, activationAt: r.activation_at.toISOString(), weight: r.weight, minPoints: r.min_points,
		maxPoints: r.max_points, semesterCap: r.semester_cap, isUsed: r.is_used, status: policyStatus(toTimes(r), all.map(toTimes), new Date()), version: r.version
	};
}

const isUniqueViolation = (err: unknown) => typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';

/**
 * <code>AdminConfigStore</code> over "ActivityCategory", "ScoreCriterion", "ScoringPolicyVersion", "Semester", "Activity",
 * "ActivityScore" and "TrainingScore" (src/db/schema.sql + admin_schema.sql). Every write and its "AuditLog" row share one
 * transaction. History is protected: policy versions are only inserted as drafts and activated, never updated in place;
 * a category used by activities is never deactivated; nothing is ever deleted.
 *
 * @example <caption>Usage</caption>
 * const store = new AdminConfigRepository(DbConnection.pool);
 * const categories = await store.listCategories(false);
 */
export class AdminConfigRepository implements AdminConfigStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	// ---- categories ----

	async listCategories(includeInactive: boolean): Promise<Category[]> {
		const { rows } = await this.pool.query<CategoryRow>(`${CATEGORY_SELECT} WHERE $1::boolean OR c.is_active ORDER BY lower(c.name), c.category_id`, [includeInactive]);
		return rows.map(toCategory);
	}

	private async loadCategory(client: Queryable, id: string, lock = false): Promise<Category | null> {
		if (!WHOLE_NUMBER.test(id)) return null;
		const { rows } = await client.query<CategoryRow>(`${CATEGORY_SELECT} WHERE c.category_id = $1::int${lock ? ' FOR UPDATE OF c' : ''}`, [id]);
		return rows[0] ? toCategory(rows[0]) : null;
	}

	createCategory(input: NewCategory, ctx: ChangeContext): Promise<CategoryChange> {
		return withTransaction(this.pool, client => this.createCategoryIn(client, input, ctx));
	}

	async createCategoryIn(client: Queryable, input: NewCategory, ctx: ChangeContext): Promise<CategoryChange> {
		const dup = await client.query(`SELECT 1 FROM "ActivityCategory" WHERE lower(btrim(name)) = lower(btrim($1))`, [input.name]);
		if (dup.rows.length > 0) return { kind: 'duplicate' };
		const { rows } = await client.query<{ id: string }>(`INSERT INTO "ActivityCategory" (name, description) VALUES ($1, $2) RETURNING category_id::text AS id`, [input.name, input.description]);
		await writeAudit(client, { actorUserId: ctx.actorUserId, entityType: 'ActivityCategory', entityId: rows[0].id, action: 'category.create', reason: ctx.reason, after: { name: input.name, description: input.description } });
		return { kind: 'ok', category: (await this.loadCategory(client, rows[0].id))! };
	}

	updateCategory(id: string, patch: CategoryPatch, version: number | null, ctx: ChangeContext): Promise<CategoryChange> {
		return withTransaction(this.pool, client => this.updateCategoryIn(client, id, patch, version, ctx));
	}

	async updateCategoryIn(client: Queryable, id: string, patch: CategoryPatch, version: number | null, ctx: ChangeContext): Promise<CategoryChange> {
		const current = await this.loadCategory(client, id, true);
		if (!current) return { kind: 'not_found' };
		if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
		if (patch.name !== undefined) {
			const dup = await client.query(`SELECT 1 FROM "ActivityCategory" WHERE lower(btrim(name)) = lower(btrim($1)) AND category_id <> $2::int`, [patch.name, id]);
			if (dup.rows.length > 0) return { kind: 'duplicate' };
		}
		if (patch.isActive === false && current.isActive && current.activityCount > 0) return { kind: 'in_use', activityCount: current.activityCount };
		const sets: string[] = [];
		const params: unknown[] = [id];
		if (patch.name !== undefined) { params.push(patch.name); sets.push(`name = $${params.length}`); }
		if (patch.description !== undefined) { params.push(patch.description); sets.push(`description = $${params.length}`); }
		if (patch.isActive !== undefined) { params.push(patch.isActive); sets.push(`is_active = $${params.length}`); }
		await client.query(`UPDATE "ActivityCategory" SET ${sets.join(', ')}, version = version + 1 WHERE category_id = $1::int`, params);
		const next = (await this.loadCategory(client, id))!;
		await writeAudit(client, {
			actorUserId: ctx.actorUserId, entityType: 'ActivityCategory', entityId: id, action: 'category.update', reason: ctx.reason,
			before: { name: current.name, description: current.description, isActive: current.isActive }, after: { name: next.name, description: next.description, isActive: next.isActive }
		});
		return { kind: 'ok', category: next };
	}

	deactivateCategory(id: string, version: number | null, ctx: ChangeContext): Promise<CategoryChange> {
		return withTransaction(this.pool, async client => {
			const current = await this.loadCategory(client, id, true);
			if (!current) return { kind: 'not_found' } as CategoryChange;
			if (version !== null && version !== current.version) return { kind: 'precondition_failed', current } as CategoryChange;
			if (current.activityCount > 0) return { kind: 'in_use', activityCount: current.activityCount } as CategoryChange;
			await client.query(`UPDATE "ActivityCategory" SET is_active = FALSE, version = version + 1 WHERE category_id = $1::int`, [id]);
			await writeAudit(client, { actorUserId: ctx.actorUserId, entityType: 'ActivityCategory', entityId: id, action: 'category.deactivate', reason: ctx.reason, before: { isActive: current.isActive }, after: { isActive: false } });
			return { kind: 'ok', category: (await this.loadCategory(client, id))! } as CategoryChange;
		});
	}

	// ---- criteria ----

	private async criteriaWhere(client: Queryable, where: string, params: unknown[]): Promise<Criterion[]> {
		const { rows } = await client.query<CriterionRow>(
			`SELECT criterion_id::text AS id, code, name, description, is_active, version FROM "ScoreCriterion" ${where} ORDER BY code`, params);
		if (rows.length === 0) return [];
		const ids = rows.map(r => r.id);
		const versions = await client.query<VersionRow>(`${VERSION_SELECT} WHERE v.criterion_id = ANY($1::bigint[]) ORDER BY v.semester_id, v.activation_at`, [ids]);
		const awards = await client.query<{ criterion_id: string, n: string }>(`SELECT criterion_id::text AS criterion_id, COUNT(*) AS n FROM "TrainingScore" WHERE criterion_id = ANY($1::bigint[]) GROUP BY criterion_id`, [ids]);
		return rows.map(r => ({
			id: r.id, code: r.code, name: r.name, description: r.description ?? '', isActive: r.is_active,
			policyVersions: versions.rows.filter(v => v.criterion_id === r.id).map(v => toVersion(v, versions.rows.filter(o => o.criterion_id === r.id))),
			awardCount: Number(awards.rows.find(a => a.criterion_id === r.id)?.n ?? 0), version: r.version
		}));
	}

	async listCriteria(includeInactive: boolean, semesterId: string | null): Promise<Criterion[]> {
		const list = await this.criteriaWhere(this.pool, 'WHERE $1::boolean OR is_active', [includeInactive]);
		return semesterId ? list.map(c => ({ ...c, policyVersions: c.policyVersions.filter(v => v.semesterId === semesterId) })) : list;
	}

	async getCriterion(id: string): Promise<Criterion | null> {
		if (!WHOLE_NUMBER.test(id)) return null;
		return (await this.criteriaWhere(this.pool, 'WHERE criterion_id = $1::bigint', [id]))[0] ?? null;
	}

	createCriterion(input: NewCriterion, ctx: ChangeContext): Promise<CriterionChange> {
		return withTransaction(this.pool, client => this.createCriterionIn(client, input, ctx));
	}

	async createCriterionIn(client: Queryable, input: NewCriterion, ctx: ChangeContext): Promise<CriterionChange> {
		const dup = await client.query(`SELECT 1 FROM "ScoreCriterion" WHERE lower(code) = lower($1)`, [input.code]);
		if (dup.rows.length > 0) return { kind: 'duplicate' };
		const { rows } = await client.query<{ id: string }>(`INSERT INTO "ScoreCriterion" (code, name, description) VALUES ($1, $2, $3) RETURNING criterion_id::text AS id`, [input.code, input.name, input.description]);
		await writeAudit(client, { actorUserId: ctx.actorUserId, entityType: 'ScoreCriterion', entityId: rows[0].id, action: 'criterion.create', reason: ctx.reason, after: { code: input.code, name: input.name } });
		return { kind: 'ok', criterion: (await this.criteriaWhere(client, 'WHERE criterion_id = $1::bigint', [rows[0].id]))[0] };
	}

	private async loadCriterionLocked(client: Queryable, id: string): Promise<Criterion | null> {
		if (!WHOLE_NUMBER.test(id)) return null;
		const locked = await client.query(`SELECT 1 FROM "ScoreCriterion" WHERE criterion_id = $1::bigint FOR UPDATE`, [id]);
		return locked.rows.length === 0 ? null : (await this.criteriaWhere(client, 'WHERE criterion_id = $1::bigint', [id]))[0];
	}

	updateCriterion(id: string, patch: CriterionPatch, version: number | null, ctx: ChangeContext): Promise<CriterionChange> {
		return withTransaction(this.pool, async (client): Promise<CriterionChange> => {
			const current = await this.loadCriterionLocked(client, id);
			if (!current) return { kind: 'not_found' };
			if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
			const sets: string[] = [];
			const params: unknown[] = [id];
			if (patch.name !== undefined) { params.push(patch.name); sets.push(`name = $${params.length}`); }
			if (patch.description !== undefined) { params.push(patch.description); sets.push(`description = $${params.length}`); }
			if (patch.isActive !== undefined) { params.push(patch.isActive); sets.push(`is_active = $${params.length}`); }
			await client.query(`UPDATE "ScoreCriterion" SET ${sets.join(', ')}, version = version + 1 WHERE criterion_id = $1::bigint`, params);
			const next = (await this.criteriaWhere(client, 'WHERE criterion_id = $1::bigint', [id]))[0];
			await writeAudit(client, {
				actorUserId: ctx.actorUserId, entityType: 'ScoreCriterion', entityId: id, action: 'criterion.update', reason: ctx.reason,
				before: { name: current.name, description: current.description, isActive: current.isActive }, after: { name: next.name, description: next.description, isActive: next.isActive }
			});
			return { kind: 'ok', criterion: next };
		});
	}

	deactivateCriterion(id: string, version: number | null, ctx: ChangeContext): Promise<CriterionChange> {
		return withTransaction(this.pool, async (client): Promise<CriterionChange> => {
			const current = await this.loadCriterionLocked(client, id);
			if (!current) return { kind: 'not_found' };
			if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
			await client.query(`UPDATE "ScoreCriterion" SET is_active = FALSE, version = version + 1 WHERE criterion_id = $1::bigint`, [id]);
			await writeAudit(client, { actorUserId: ctx.actorUserId, entityType: 'ScoreCriterion', entityId: id, action: 'criterion.deactivate', reason: ctx.reason, before: { isActive: current.isActive }, after: { isActive: false } });
			return { kind: 'ok', criterion: (await this.criteriaWhere(client, 'WHERE criterion_id = $1::bigint', [id]))[0] };
		});
	}

	// ---- policy versions ----

	async listPolicyVersions(criterionId: string): Promise<PolicyVersion[] | null> {
		const criterion = await this.getCriterion(criterionId);
		return criterion ? criterion.policyVersions : null;
	}

	createPolicyVersion(criterionId: string, input: NewPolicyVersion, ctx: ChangeContext): Promise<PolicyChange> {
		return withTransaction(this.pool, client => this.createPolicyVersionIn(client, criterionId, input, ctx));
	}

	async createPolicyVersionIn(client: Queryable, criterionId: string, input: NewPolicyVersion, ctx: ChangeContext): Promise<PolicyChange> {
		if (!WHOLE_NUMBER.test(criterionId)) return { kind: 'not_found' };
		const criterion = await client.query(`SELECT 1 FROM "ScoreCriterion" WHERE criterion_id = $1::bigint FOR UPDATE`, [criterionId]);
		if (criterion.rows.length === 0) return { kind: 'not_found' };
		if (!WHOLE_NUMBER.test(input.semesterId) || (await client.query(`SELECT 1 FROM "Semester" WHERE semester_id = $1::int`, [input.semesterId])).rows.length === 0) {
			return { kind: 'unknown_semester' };
		}
		const same = await client.query<{ id: string }>(
			`${VERSION_SELECT} WHERE v.criterion_id = $1::bigint AND v.semester_id = $2::int AND v.activation_at = $3`, [criterionId, input.semesterId, input.activationAt]);
		if (same.rows.length > 0) return { kind: 'duplicate', used: (same.rows[0] as unknown as VersionRow).is_used };
		const { rows } = await client.query<{ id: string }>(
			`INSERT INTO "ScoringPolicyVersion" (criterion_id, semester_id, activation_at, weight, min_points, max_points, semester_cap)
			 VALUES ($1::bigint, $2::int, $3, $4, $5, $6, $7) RETURNING policy_version_id::text AS id`,
			[criterionId, input.semesterId, input.activationAt, input.weight, input.minPoints, input.maxPoints, input.semesterCap]);
		await writeAudit(client, {
			actorUserId: ctx.actorUserId, entityType: 'ScoringPolicyVersion', entityId: rows[0].id, action: 'policy.create', reason: ctx.reason,
			after: { criterionId, semesterId: input.semesterId, activationAt: input.activationAt.toISOString(), weight: input.weight, minPoints: input.minPoints, maxPoints: input.maxPoints, semesterCap: input.semesterCap }
		});
		return { kind: 'ok', version: (await this.loadVersion(client, criterionId, rows[0].id))! };
	}

	private async loadVersion(client: Queryable, criterionId: string, versionId: string): Promise<PolicyVersion | null> {
		if (!WHOLE_NUMBER.test(criterionId) || !WHOLE_NUMBER.test(versionId)) return null;
		const { rows } = await client.query<VersionRow>(`${VERSION_SELECT} WHERE v.criterion_id = $1::bigint ORDER BY v.semester_id, v.activation_at`, [criterionId]);
		const row = rows.find(r => r.id === versionId);
		return row ? toVersion(row, rows) : null;
	}

	activatePolicyVersion(criterionId: string, versionId: string, version: number | null, ctx: ChangeContext): Promise<PolicyChange> {
		return withTransaction(this.pool, async (client): Promise<PolicyChange> => {
			if (!WHOLE_NUMBER.test(criterionId) || !WHOLE_NUMBER.test(versionId)) return { kind: 'not_found' };
			const locked = await client.query(`SELECT 1 FROM "ScoringPolicyVersion" WHERE policy_version_id = $1::bigint AND criterion_id = $2::bigint FOR UPDATE`, [versionId, criterionId]);
			if (locked.rows.length === 0) return { kind: 'not_found' };
			const current = (await this.loadVersion(client, criterionId, versionId))!;
			if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
			if (current.status !== 'draft') return { kind: 'invalid_state', message: 'This version was already activated' };
			await client.query(`UPDATE "ScoringPolicyVersion" SET activated_at = CURRENT_TIMESTAMP, version = version + 1 WHERE policy_version_id = $1::bigint`, [versionId]);
			const next = (await this.loadVersion(client, criterionId, versionId))!;
			await writeAudit(client, { actorUserId: ctx.actorUserId, entityType: 'ScoringPolicyVersion', entityId: versionId, action: 'policy.activate', reason: ctx.reason, before: { status: 'draft' }, after: { status: next.status } });
			return { kind: 'ok', version: next };
		});
	}

	async previewPolicyVersion(criterionId: string, versionId: string): Promise<PolicyPreview | null> {
		const proposed = await this.loadVersion(this.pool, criterionId, versionId);
		if (!proposed) return null;
		const all = (await this.listPolicyVersions(criterionId)) ?? [];
		const currentVersion = all.find(v => v.id !== versionId && v.semesterId === proposed.semesterId && v.status === 'active') ?? null;
		const activities = await this.pool.query<{ n: string }>(
			`SELECT COUNT(DISTINCT a.activity_id) AS n FROM "ActivityScore" s
			 JOIN "ScoringPolicyVersion" pv ON pv.policy_version_id = s.policy_version_id
			 JOIN "Activity" a ON a.activity_id = s.activity_id
			 WHERE pv.criterion_id = $1::bigint AND a.semester_id = $2::int`, [criterionId, proposed.semesterId]);
		const awards = await this.pool.query<{ n: string }>(`SELECT COUNT(*) AS n FROM "TrainingScore" WHERE criterion_id = $1::bigint AND semester_id = $2::int`, [criterionId, proposed.semesterId]);
		const warnings: string[] = [];
		if (new Date(proposed.activationAt).getTime() <= Date.now()) warnings.push('This version takes effect immediately. Awards already made keep the version they were made under.');
		return {
			versionId, criterionId, affectedSemesters: [proposed.semesterId], currentVersion, proposedVersion: proposed,
			affectedActivityCount: Number(activities.rows[0].n), existingAwardCount: Number(awards.rows[0].n), warnings
		};
	}

	// ---- imports ----

	async importLookups(): Promise<ConfigImportLookups> {
		const categories = await this.listCategories(true);
		const criteria = await this.listCriteria(true, null);
		const semesters = await this.pool.query<{ id: string }>(`SELECT semester_id::text AS id FROM "Semester" ORDER BY semester_id`);
		return {
			categories: categories.map(c => ({ id: c.id, name: c.name, isActive: c.isActive, activityCount: c.activityCount })),
			criteria: criteria.map(c => ({ id: c.id, code: c.code, name: c.name, awardCount: c.awardCount })),
			versions: criteria.flatMap(c => c.policyVersions.map(v => ({ criterionId: c.id, criterionCode: c.code, semesterId: v.semesterId, activationAt: v.activationAt, isUsed: v.isUsed }))),
			semesterIds: semesters.rows.map(r => r.id)
		};
	}

	/** Applies one category row of a confirmed import. <code>conflict</code> means the data changed since validation. */
	async applyCategoryRowIn(client: Queryable, row: PreparedCategoryRow, ctx: ChangeContext): Promise<'created' | 'updated' | 'unchanged' | 'conflict'> {
		const found = await client.query<{ id: string }>(`SELECT category_id::text AS id FROM "ActivityCategory" WHERE lower(btrim(name)) = lower(btrim($1)) FOR UPDATE`, [row.name]);
		if (found.rows.length === 0) {
			const created = await this.createCategoryIn(client, { name: row.name, description: row.description }, ctx);
			if (created.kind !== 'ok') return 'conflict';
			if (!row.isActive) {
				const off = await this.updateCategoryIn(client, created.category.id, { isActive: false }, null, ctx);
				return off.kind === 'ok' ? 'created' : 'conflict';
			}
			return 'created';
		}
		const result = await this.updateCategoryIn(client, found.rows[0].id, { description: row.description, isActive: row.isActive }, null, ctx);
		return result.kind === 'ok' ? 'updated' : 'conflict';
	}

	/** Applies one criterion row: creates the criterion when its code is new, then adds a draft policy version when the row has one. */
	async applyCriterionRowIn(client: Queryable, row: PreparedCriterionRow, ctx: ChangeContext): Promise<'created' | 'updated' | 'conflict'> {
		let criterionId: string;
		let created = false;
		const found = await client.query<{ id: string }>(`SELECT criterion_id::text AS id FROM "ScoreCriterion" WHERE lower(code) = lower($1) FOR UPDATE`, [row.code]);
		if (found.rows.length === 0) {
			const made = await this.createCriterionIn(client, { code: row.code, name: row.name, description: row.description }, ctx);
			if (made.kind !== 'ok') return 'conflict';
			criterionId = made.criterion.id;
			created = true;
		} else {
			criterionId = found.rows[0].id;
		}
		if (row.policy) {
			const made = await this.createPolicyVersionIn(client, criterionId, row.policy, ctx);
			if (made.kind !== 'ok') return 'conflict';
		}
		return created ? 'created' : 'updated';
	}

	/** Re-throws a unique violation as a plain boolean for callers that map it to a conflict. */
	static isUniqueViolation(err: unknown): boolean {
		return isUniqueViolation(err);
	}
}
