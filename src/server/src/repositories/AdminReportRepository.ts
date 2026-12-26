import type { Pool } from 'pg';
import type { ActivityReport, AdminReportStore, OverviewReport, RegistrationReport, ReportFilters, TrainingScoreReport } from '../types/AdminReport.ts';
import { withTransaction } from './AdminAudit.ts';
import { summarizeTrainingScoreReport } from '../services/TrainingScoreReportSummary.ts';

/** Builds a WHERE clause with bound parameters only; filter values never reach the SQL text. */
class Scope {
	readonly params: unknown[] = [];
	readonly clauses: string[] = [];
	private bind(value: unknown): string { this.params.push(value); return `$${this.params.length}`; }

	semester(column: string, f: ReportFilters, conductYear = false): this {
		if (f.semesterId) this.clauses.push(`${column} = ${this.bind(f.semesterId)}::int`);
		if (f.academicYear) {
			const from = this.bind(f.academicYear.from), to = this.bind(f.academicYear.to);
			const dateRange = `starts_at >= make_date(${from}::int, 8, 1) AND starts_at < make_date(${to}::int, 8, 1)`;
			// Conduct Semester codes carry the academic year; preserve the legacy date fallback.
			// Other report types keep their existing activity-calendar semantics.
			const yearFilter = conductYear
				? `CASE WHEN btrim(quarter_academic_year) ~ '^[123][0-9]{4}$'
					THEN substring(btrim(quarter_academic_year) from 2 for 4)::int = ${from}::int
					ELSE (${dateRange}) END`
				: dateRange;
			this.clauses.push(`${column} IN (SELECT semester_id FROM "Semester" WHERE ${yearFilter})`);
		}
		return this;
	}
	organization(column: string, f: ReportFilters): this {
		if (f.organizationId) this.clauses.push(`${column} = ${this.bind(f.organizationId)}::bigint`);
		return this;
	}
	/** Inclusive date range on a timestamp column, read as Vietnam time. */
	dates(column: string, f: ReportFilters): this {
		if (f.from) this.clauses.push(`(${column} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= ${this.bind(f.from)}::date`);
		if (f.to) this.clauses.push(`(${column} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= ${this.bind(f.to)}::date`);
		return this;
	}
	get where(): string { return this.clauses.length > 0 ? `WHERE ${this.clauses.join(' AND ')}` : ''; }
	and(extra: string): string { return this.clauses.length > 0 ? `WHERE ${extra} AND ${this.clauses.join(' AND ')}` : `WHERE ${extra}`; }
}

const n = (v: unknown) => Number(v ?? 0);

/**
 * Read-only <code>AdminReportStore</code> over "Activity", "Registration", "Participation", "TrainingScore", "Recognition",
 * "Student", "User", "Organization", "ActivityCategory" and "Semester". Score reports read one consistent snapshot
 * (UC-31 postcondition). A database error is thrown so no zeros are published for a failed query.
 *
 * @example <caption>Usage</caption>
 * const store = new AdminReportRepository(DbConnection.pool);
 * const report = await store.registrations({ semesterId: '20261' });
 */
export class AdminReportRepository implements AdminReportStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	private activityScope(f: ReportFilters): Scope {
		return new Scope().semester('a.semester_id', f).organization('a.organization_id', f).dates('a.registration_opens_at', f);
	}

	async overview(f: ReportFilters): Promise<OverviewReport> {
		const users = await this.pool.query(`SELECT (SELECT COUNT(*) FROM "User") AS users, (SELECT COUNT(*) FROM "Student") AS students,
			(SELECT COUNT(*) FROM "UserRole" ur JOIN "Role" r ON r.role_id = ur.role_id WHERE r.code = 'manager') AS managers`);
		const scope = this.activityScope(f);
		const activities = await this.pool.query(`SELECT COUNT(*) AS n FROM "Activity" a ${scope.where}`, scope.params);
		const regScope = new Scope().semester('a.semester_id', f).organization('a.organization_id', f).dates('r.registered_at', f);
		const registrations = await this.pool.query(
			`SELECT COUNT(*) AS n FROM "Registration" r JOIN "Activity" a ON a.activity_id = r.activity_id ${regScope.and(`r.status = 'confirmed'`)}`, regScope.params);
		return {
			totalUsers: n(users.rows[0].users), totalStudents: n(users.rows[0].students), totalManagers: n(users.rows[0].managers),
			totalActivities: n(activities.rows[0].n), totalRegistrations: n(registrations.rows[0].n)
		};
	}

	async activities(f: ReportFilters): Promise<ActivityReport> {
		const scope = this.activityScope(f);
		const byStatus = await this.pool.query<{ status: string, n: string }>(`SELECT a.status, COUNT(*) AS n FROM "Activity" a ${scope.where} GROUP BY a.status ORDER BY a.status`, scope.params);
		const byCategory = await this.pool.query<{ id: string, name: string, n: string }>(
			`SELECT c.category_id::text AS id, c.name, COUNT(*) AS n FROM "Activity" a JOIN "ActivityCategory" c ON c.category_id = a.category_id ${scope.where}
			 GROUP BY c.category_id, c.name ORDER BY lower(c.name)`, scope.params);
		const byOrganization = await this.pool.query<{ id: string, name: string, n: string }>(
			`SELECT o.organization_id::text AS id, o.name, COUNT(*) AS n FROM "Activity" a JOIN "Organization" o ON o.organization_id = a.organization_id ${scope.where}
			 GROUP BY o.organization_id, o.name ORDER BY lower(o.name)`, scope.params);
		const confirmed = await this.pool.query<{ n: string }>(
			`SELECT COUNT(*) AS n FROM "Registration" r JOIN "Activity" a ON a.activity_id = r.activity_id ${scope.and(`r.status = 'confirmed'`)}`, scope.params);
		const verified = await this.pool.query<{ n: string }>(
			`SELECT COUNT(*) AS n FROM "Participation" p JOIN "Registration" r ON r.registration_id = p.registration_id JOIN "Activity" a ON a.activity_id = r.activity_id ${scope.and('p.invalidated_at IS NULL')}`, scope.params);
		const count = (status: string) => n(byStatus.rows.find(r => r.status === status)?.n);
		return {
			totals: {
				activities: byStatus.rows.reduce((sum, r) => sum + n(r.n), 0), published: count('published'), completed: count('completed'), cancelled: count('cancelled'),
				registrationsConfirmed: n(confirmed.rows[0].n), verifiedParticipations: n(verified.rows[0].n)
			},
			byStatus: byStatus.rows.map(r => ({ status: r.status, count: n(r.n) })),
			byCategory: byCategory.rows.map(r => ({ categoryId: r.id, name: r.name, count: n(r.n) })),
			byOrganization: byOrganization.rows.map(r => ({ organizationId: r.id, name: r.name, count: n(r.n) }))
		};
	}

	async registrations(f: ReportFilters): Promise<RegistrationReport> {
		const scope = new Scope().semester('a.semester_id', f).organization('a.organization_id', f).dates('r.registered_at', f);
		const { rows } = await this.pool.query<{ week: string, status: string, n: string }>(
			`SELECT to_char(date_trunc('week', r.registered_at AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD') AS week, r.status, COUNT(*) AS n
			 FROM "Registration" r JOIN "Activity" a ON a.activity_id = r.activity_id ${scope.and(`r.status IN ('confirmed', 'waitlisted', 'cancelled')`)}
			 GROUP BY 1, 2 ORDER BY 1`, scope.params);
		const weeks = new Map<string, { weekStart: string, confirmed: number, waitlisted: number, cancelled: number }>();
		const totals = { confirmed: 0, waitlisted: 0, cancelled: 0 };
		for (const r of rows) {
			const week = weeks.get(r.week) ?? { weekStart: r.week, confirmed: 0, waitlisted: 0, cancelled: 0 };
			const key = r.status as 'confirmed' | 'waitlisted' | 'cancelled';
			week[key] += n(r.n);
			totals[key] += n(r.n);
			weeks.set(r.week, week);
		}
		return { totals, weekly: [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)) };
	}

	async trainingScores(f: ReportFilters): Promise<TrainingScoreReport> {
		const scope = new Scope().semester('semester_id',f,true);
		return withTransaction(this.pool,async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
			const { rows } = await db.query<{ studentId: string; semesterId: string | null }>(`
				SELECT s.user_id AS "studentId",terms.semester_id::text AS "semesterId"
				FROM "Student" s LEFT JOIN (SELECT semester_id FROM "Semester" ${scope.where}) terms ON true
				ORDER BY s.user_id,terms.semester_id`,scope.params);
			const activityIds = f.organizationId ? new Set((await db.query<{ activity_id: string }>(
				'SELECT activity_id FROM "Activity" WHERE organization_id=$1',[f.organizationId])).rows.map(row => row.activity_id)) : undefined;
			const { coverage,totalStudents,averageScore,distribution } = await summarizeTrainingScoreReport(db,
				rows.map(row => ({ ...row,activityIds })),f.from || f.to ? { from:f.from,to:f.to } : undefined);
			return { semesterId:f.semesterId,coverage,totalStudents,averageScore,distribution };
		});
	}
}

