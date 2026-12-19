import type { ReportScoreCoverage } from '../services/TrainingScoreReportSummary.ts';

// Types of the manager's activity reports and their export (UC-20), shaped like openapi.yaml 1.5.0 (specs/007-activity-management).

export type ReportArea = 'activities' | 'registrations' | 'training-scores';
export type ReportScope = 'activity' | 'department';
export type ExportFormat = 'csv' | 'pdf';

export const REPORT_AREAS: readonly ReportArea[] = ['activities', 'registrations', 'training-scores'];

/** A validated report request. Dates are `YYYY-MM-DD` (Vietnam time, both ends included). */
export interface ReportQuery {
	scope: ReportScope,
	activityId?: string,
	organizationId?: string,
	/** For an organization report: the organization and its descendants in the manager's scope (D-055). */
	organizationIds?: string[],
	from: string,
	to: string
}

export interface ReportHeader {
	scope: ReportScope,
	activityId: string | null,
	organizationId: string | null,
	period: { from: string, to: string }
}

export interface ActivitiesReport extends ReportHeader {
	totals: { activities: number, sessions: number },
	byStatus: Record<string, number>,
	breakdown: { activityId: string, title: string, status: string }[]
}

export interface RegistrationsReport extends ReportHeader {
	/** Separate counts, never summed. */
	registrations: { confirmed: number, waitlisted: number, cancelled: number, pendingApproval: number, rejected: number },
	attendance: { attended: number, absent: number },
	participation: { verified: number },
	breakdown: { activityId: string, title: string, confirmed: number, waitlisted: number, cancelled: number, attended: number, absent: number, verified: number }[]
}

export interface TrainingScoresReport extends ReportHeader {
	verifiedAwards: number,
	coverage: ReportScoreCoverage,
	distribution: { band: string, students: number }[]
}

export type AnyReport = ActivitiesReport | RegistrationsReport | TrainingScoresReport;

/** Read-only aggregates; a database error is thrown, never turned into zeros (UC-20 A5). */
export interface ManagerReportStore {
	activities(q: ReportQuery): Promise<Omit<ActivitiesReport, keyof ReportHeader>>,
	registrations(q: ReportQuery): Promise<Omit<RegistrationsReport, keyof ReportHeader>>,
	trainingScores(q: ReportQuery): Promise<Omit<TrainingScoresReport, keyof ReportHeader>>
}
