"use client";

import { adminReportsService } from "@/features/admin-reports/services/admin-reports.service";
import type { ReportArea, ReportData, ReportFilters } from "@/features/admin-reports/types/admin-reports";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/**
 * One report (UC-31). The data of an earlier request is never kept: while a new request runs the status is "loading", and
 * after a failure there is no data, so stale figures cannot be shown as current (A5).
 */
export function useReport(area: ReportArea, filters: ReportFilters) {
  return useAsyncResource<ReportData>(() => adminReportsService.getReport(area, filters), [area, filters]);
}
