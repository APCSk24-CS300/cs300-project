import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import type { ActivityReport, RegistrationReport, ReportArea, ReportData, ReportFilters, TrainingScoreReport } from "@/features/admin-reports/types/admin-reports";

interface Envelope<T> {
  success: boolean;
  data: T;
}
type TrainingDTO = components["schemas"]["TrainingScoreReportResponse"]["data"];

/** UC-31: read-only reports. A failure is thrown, so the screen never shows earlier figures as current. */
export interface AdminReportsService {
  getReport(area: ReportArea, filters: ReportFilters): Promise<ReportData>;
}

export function reportQuery(f: ReportFilters): string {
  const params = new URLSearchParams();
  if (f.semesterId.trim()) params.set("semesterId", f.semesterId.trim());
  if (f.from) params.set("from", f.from);
  if (f.to) params.set("to", f.to);
  if (f.organizationId.trim()) params.set("organizationId", f.organizationId.trim());
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

class HttpAdminReportsService implements AdminReportsService {
  async getReport(area: ReportArea, filters: ReportFilters): Promise<ReportData> {
    const path = `/admin/reports/${area}${reportQuery(filters)}`;
    if (area === "activities") {
      const data = unwrap(await api.get<Envelope<ActivityReport>>(path));
      return { area, data: { totals: data.totals, byStatus: data.byStatus ?? [], byCategory: data.byCategory ?? [], byOrganization: data.byOrganization ?? [] } };
    }
    if (area === "registrations") {
      const data = unwrap(await api.get<Envelope<RegistrationReport>>(path));
      return { area, data: { totals: data.totals, weekly: data.weekly ?? [] } };
    }
    const dto = unwrap(await api.get<Envelope<NonNullable<TrainingDTO>>>(path));
    const data: TrainingScoreReport = {
      semesterId: dto.semesterId ?? null,
      totalStudents: dto.totalStudents ?? 0,
      averageScore: dto.averageScore,
      coverage: dto.coverage,
      distribution: (dto.distribution ?? []).map((b) => ({ range: b.range ?? "", studentCount: b.studentCount ?? 0 })),
    };
    return { area, data };
  }
}

export const adminReportsService: AdminReportsService = new HttpAdminReportsService();
