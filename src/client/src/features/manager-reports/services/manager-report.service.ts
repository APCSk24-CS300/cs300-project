import { api, unwrap, type ApiResponse } from "@/libs/api-client";
import type {
  ExportFormat, ManagerActivitiesReport, ManagerRegistrationsReport, ManagerTrainingScoresReport, ReportArea, ReportQuery,
} from "@/features/manager-reports/types/manager-reports";

interface Envelope<T> {
  success: boolean;
  data: T;
}

/** One literal path per area, so the path allowlist test can check each of them. */
const REPORT_PATH: Record<ReportArea, string> = {
  activities: "/manager/reports/activities",
  registrations: "/manager/reports/registrations",
  "training-scores": "/manager/reports/training-scores",
};

export interface ReportOf {
  activities: ManagerActivitiesReport;
  registrations: ManagerRegistrationsReport;
  "training-scores": ManagerTrainingScoresReport;
}

/** The query string of a report or an export: only what the scope needs, dates as YYYY-MM-DD. */
export function reportParams(query: ReportQuery): string {
  const p = new URLSearchParams();
  p.set("scope", query.scope);
  if (query.scope === "activity") p.set("activityId", query.activityId);
  else p.set("organizationId", query.organizationId);
  p.set("from", query.from);
  p.set("to", query.to);
  return p.toString();
}

/** Activity statistics and their export (UC-20). One HTTP service; the figures and the files come from the same query on the server. */
export const managerReportService = {
  async get<A extends ReportArea>(area: A, query: ReportQuery): Promise<ReportOf[A]> {
    return unwrap(await api.get<Envelope<ReportOf[A]>>(`${REPORT_PATH[area]}?${reportParams(query)}`));
  },

  /** The file of one area as CSV or PDF, for `saveDownloadedFile`. A failure is thrown as an `ApiError`, never a partial file (UC-20 A7). */
  download(area: ReportArea, format: ExportFormat, query: ReportQuery): Promise<ApiResponse<Blob>> {
    return api.request<Blob>(`${REPORT_PATH[area]}/export?${reportParams(query)}&format=${format}`, "GET", { responseType: "blob" });
  },
};
