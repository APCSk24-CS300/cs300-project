import type { Pool } from 'pg';
import { withTransaction } from './AdminAudit.ts';
import { summarizeTrainingScoreReport } from '../services/TrainingScoreReportSummary.ts';
import type { ActivitiesReport, ManagerReportStore, RegistrationsReport, ReportHeader, ReportQuery, TrainingScoresReport } from '../types/ManagerReport.ts';

const VN = '+07:00';
const n = (v: string | number | null | undefined): number => Number(v ?? 0);

/** The start of the first day and the start of the day after the last day, both in Vietnam time, as the half-open period of a report. */
function period(q: ReportQuery): { from: string, to: string } {
	const next = new Date(Date.parse(`${q.to}T00:00:00${VN}`) + 24 * 3_600_000);
	const toExclusive = new Date(next.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
	return { from: `${q.from}T00:00:00${VN}`, to: `${toExclusive}T00:00:00${VN}` };
}

/**
 * Activities of the report: the whole department (one organization) or one activity, whose first session starts in the period (an activity
 * without a session counts by its registration opening time). The period decides what is counted, not the semester.
 */
function scoped(q: ReportQuery): { sql: string, params: unknown[] } {
	const p = period(q);
	const where = q.scope === 'department' ? 'a.organization_id = ANY($1::bigint[])' : 'a.activity_id = $1';
	const key = q.scope === 'department' ? (q.organizationIds ?? (q.organizationId ? [q.organizationId] : [])).map(Number) : q.activityId;
	return {
		sql: `WITH inperiod AS (
			SELECT a.activity_id, a.title, a.status, a.scoring_semester_id FROM "Activity" a
			WHERE ${where}
			  AND COALESCE((SELECT MIN(s.starts_at) FROM "ActivitySchedule" s WHERE s.activity_id = a.activity_id), a.registration_opens_at) >= $2::timestamptz
			  AND COALESCE((SELECT MIN(s.starts_at) FROM "ActivitySchedule" s WHERE s.activity_id = a.activity_id), a.registration_opens_at) < $3::timestamptz
		)`,
		params: [key, p.from, p.to]
	};
}

type Body<T> = Omit<T, keyof ReportHeader>;

/**
 * Read-only <code>ManagerReportStore</code> (UC-20). One aggregate query per measure, parameters only. Confirmed, waitlisted and cancelled are
 * returned as separate numbers; pending and rejected are returned too so the figures can be explained.
 */
export class ManagerReportRepository implements ManagerReportStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async activities(q: ReportQuery): Promise<Body<ActivitiesReport>> {
		const { sql, params } = scoped(q);
		const byStatus = await this.pool.query<{ status: string, c: string }>(`${sql} SELECT status, COUNT(*) AS c FROM inperiod GROUP BY status`, params);
		const sessions = await this.pool.query<{ c: string }>(`${sql} SELECT COUNT(*) AS c FROM "ActivitySchedule" s JOIN inperiod i ON i.activity_id = s.activity_id`, params);
		const rows = await this.pool.query<{ activity_id: string, title: string, status: string }>(`${sql} SELECT activity_id, title, status FROM inperiod ORDER BY title, activity_id`, params);
		const map: Record<string, number> = {};
		for (const r of byStatus.rows) map[r.status] = n(r.c);
		return {
			totals: { activities: rows.rows.length, sessions: n(sessions.rows[0]?.c) },
			byStatus: map,
			breakdown: rows.rows.map(r => ({ activityId: r.activity_id, title: r.title, status: r.status }))
		};
	}

	async registrations(q: ReportQuery): Promise<Body<RegistrationsReport>> {
		const { sql, params } = scoped(q);
		const { rows } = await this.pool.query<{ activity_id: string, title: string, confirmed: string, waitlisted: string, cancelled: string, pending: string, rejected: string }>(
			`${sql}
			 SELECT i.activity_id, i.title,
			        COUNT(*) FILTER (WHERE r.status = 'confirmed') AS confirmed, COUNT(*) FILTER (WHERE r.status = 'waitlisted') AS waitlisted,
			        COUNT(*) FILTER (WHERE r.status = 'cancelled') AS cancelled, COUNT(*) FILTER (WHERE r.status = 'pending_approval') AS pending,
			        COUNT(*) FILTER (WHERE r.status = 'rejected') AS rejected
			 FROM inperiod i LEFT JOIN "Registration" r ON r.activity_id = i.activity_id GROUP BY i.activity_id, i.title ORDER BY i.title, i.activity_id`, params);
		const attendance = await this.pool.query<{ activity_id: string, attended: string, absent: string }>(
			`${sql}
			 SELECT at.activity_id, COUNT(*) FILTER (WHERE at.status = 'attended') AS attended, COUNT(*) FILTER (WHERE at.status = 'absent') AS absent
			 FROM "Attendance" at JOIN inperiod i ON i.activity_id = at.activity_id GROUP BY at.activity_id`, params);
		const verified = await this.pool.query<{ activity_id: string, c: string }>(
			`${sql}
			 SELECT r.activity_id, COUNT(*) AS c FROM "Participation" p JOIN "Registration" r ON r.registration_id = p.registration_id
			 JOIN inperiod i ON i.activity_id = r.activity_id WHERE p.invalidated_at IS NULL GROUP BY r.activity_id`, params);
		const att = new Map(attendance.rows.map(r => [r.activity_id, r]));
		const ver = new Map(verified.rows.map(r => [r.activity_id, n(r.c)]));
		const breakdown = rows.map(r => ({
			activityId: r.activity_id, title: r.title, confirmed: n(r.confirmed), waitlisted: n(r.waitlisted), cancelled: n(r.cancelled),
			attended: n(att.get(r.activity_id)?.attended), absent: n(att.get(r.activity_id)?.absent), verified: ver.get(r.activity_id) ?? 0
		}));
		const sum = (f: (b: typeof breakdown[number]) => number) => breakdown.reduce((total, b) => total + f(b), 0);
		return {
			registrations: {
				confirmed: sum(b => b.confirmed), waitlisted: sum(b => b.waitlisted), cancelled: sum(b => b.cancelled),
				pendingApproval: rows.reduce((t, r) => t + n(r.pending), 0), rejected: rows.reduce((t, r) => t + n(r.rejected), 0)
			},
			attendance: { attended: sum(b => b.attended), absent: sum(b => b.absent) },
			participation: { verified: sum(b => b.verified) },
			breakdown
		};
	}

	async trainingScores(q: ReportQuery): Promise<Body<TrainingScoresReport>> {
		const { sql, params } = scoped(q);
		return withTransaction(this.pool,async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
			const { rows } = await db.query<{ studentId: string; semesterId: string | null; activities: string[] }>(`${sql}
				SELECT r.user_id AS "studentId",i.scoring_semester_id::text AS "semesterId",array_agg(DISTINCT i.activity_id) AS activities
				FROM "Registration" r JOIN inperiod i USING (activity_id) WHERE r.status='confirmed'
				GROUP BY r.user_id,i.scoring_semester_id`,params);
			const { verifiedAwards,coverage,distribution } = await summarizeTrainingScoreReport(db,rows.map(row =>
				({ ...row,activityIds:new Set(row.activities) })));
			return { verifiedAwards,coverage,distribution:distribution.map(row => ({ band:row.range,students:row.studentCount })) };
		});
	}
}
