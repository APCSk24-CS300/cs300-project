import type { ReportScoreCoverage } from '../services/TrainingScoreReportSummary.ts';

// System reports for the administrator (UC-31), shaped like openapi.yaml. Read-only: no method changes a source record.

export interface ReportFilters {
	semesterId?: string,
	/** Academic year such as 2026-2027: semesters that start from August of the first year up to July of the second. */
	academicYear?: { from: number, to: number },
	/** Inclusive dates, YYYY-MM-DD. */
	from?: string,
	to?: string,
	organizationId?: string
}

export interface OverviewReport {
	totalUsers: number,
	totalStudents: number,
	totalManagers: number,
	totalActivities: number,
	totalRegistrations: number
}

export interface ActivityReport {
	totals: { activities: number, published: number, completed: number, cancelled: number, registrationsConfirmed: number, verifiedParticipations: number },
	byStatus: { status: string, count: number }[],
	byCategory: { categoryId: string, name: string, count: number }[],
	byOrganization: { organizationId: string, name: string, count: number }[]
}

/** Confirmed, waitlisted and cancelled registrations are separate counts and are never summed into one total. */
export interface RegistrationReport {
	totals: { confirmed: number, waitlisted: number, cancelled: number },
	weekly: { weekStart: string, confirmed: number, waitlisted: number, cancelled: number }[]
}

export interface TrainingScoreReport {
	semesterId?: string,
	totalStudents: number,
	averageScore: number | null,
	coverage: ReportScoreCoverage,
	distribution: { range: string, studentCount: number }[]
}

/** Aggregation over the source records. A failure must surface as an error, never as stale or partial figures. */
export interface AdminReportStore {
	overview(filters: ReportFilters): Promise<OverviewReport>,
	activities(filters: ReportFilters): Promise<ActivityReport>,
	registrations(filters: ReportFilters): Promise<RegistrationReport>,
	trainingScores(filters: ReportFilters): Promise<TrainingScoreReport>
}
