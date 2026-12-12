/** Activity statistics and reports (UC-20), manager only. Confirmed, waitlisted and cancelled registrations are never summed. */
import { msg } from "@/i18n/message";
import type { components } from "@/types/openapi.gen";

type S = components["schemas"];

export type ReportArea = "activities" | "registrations" | "training-scores";
export type ReportScopeKind = "activity" | "department";
export type ExportFormat = "csv" | "pdf";

export const REPORT_AREA_LABEL: Record<ReportArea, string> = {
  activities: msg("managerReports.area.activities"),
  registrations: msg("managerReports.area.registrations"),
  "training-scores": msg("managerReports.area.trainingScores"),
};

/** What the manager chose; dates are YYYY-MM-DD and every field is required before a request is sent. */
export interface ReportQuery {
  scope: ReportScopeKind;
  activityId: string;
  organizationId: string;
  from: string;
  to: string;
}

export const EMPTY_REPORT_QUERY: ReportQuery = { scope: "department", activityId: "", organizationId: "", from: "", to: "" };

export type ManagerActivitiesReport = S["ManagerActivitiesReport"];
export type ManagerRegistrationsReport = S["ManagerRegistrationsReport"];
export type ManagerTrainingScoresReport = S["ManagerTrainingScoresReport"];
