import { msg } from "@/i18n/message";
import type { components } from "@/types/openapi.gen";
/** System Reports (UC-31): three areas, read-only. Confirmed, waitlisted and cancelled registrations are never summed. */

export type ReportArea = "activities" | "registrations" | "training-scores";

export const REPORT_AREA_LABEL: Record<ReportArea, string> = {
  activities: msg("adminReports.area.activities"),
  registrations: msg("adminReports.area.registrations"),
  "training-scores": msg("adminReports.area.trainingScores"),
};

/** Filters as the user enters them; empty string means "not set". Dates are YYYY-MM-DD. */
export interface ReportFilters {
  semesterId: string;
  from: string;
  to: string;
  organizationId: string;
}

export const EMPTY_REPORT_FILTERS: ReportFilters = { semesterId: "", from: "", to: "", organizationId: "" };

export interface ActivityReport {
  totals: { activities: number; published: number; completed: number; cancelled: number; registrationsConfirmed: number; verifiedParticipations: number };
  byStatus: { status: string; count: number }[];
  byCategory: { categoryId: string; name: string; count: number }[];
  byOrganization: { organizationId: string; name: string; count: number }[];
}

export interface RegistrationReport {
  totals: { confirmed: number; waitlisted: number; cancelled: number };
  weekly: { weekStart: string; confirmed: number; waitlisted: number; cancelled: number }[];
}

export interface TrainingScoreReport {
  semesterId: string | null;
  totalStudents: number;
  averageScore: number | null;
  coverage: components["schemas"]["TrainingScoreReportCoverage"];
  distribution: { range: string; studentCount: number }[];
}

export type ReportData =
  | { area: "activities"; data: ActivityReport }
  | { area: "registrations"; data: RegistrationReport }
  | { area: "training-scores"; data: TrainingScoreReport };

/** True when the figures of a report are all zero: shown as a zero-data state, not as an error (UC-31 A3). */
export function isEmptyReport(report: ReportData): boolean {
  switch (report.area) {
    case "activities":
      return report.data.totals.activities === 0;
    case "registrations":
      return report.data.weekly.length === 0;
    case "training-scores":
      return report.data.distribution.every((b) => b.studentCount === 0) || report.data.totalStudents === 0;
  }
}

/** A date range whose end is before its start is explained before any request is made (UC-31 A2). */
export function filterError(f: ReportFilters): string | undefined {
  return f.from && f.to && f.to < f.from ? msg("adminReports.view.rangeError") : undefined;
}
