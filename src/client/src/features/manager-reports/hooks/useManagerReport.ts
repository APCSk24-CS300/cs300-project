"use client";

import { managerReportService, type ReportOf } from "@/features/manager-reports/services/manager-report.service";
import type { ReportArea, ReportQuery } from "@/features/manager-reports/types/manager-reports";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/**
 * One report area for the applied query. Nothing is requested until a valid query has been applied, and a new query or area shows the
 * loading state, never the figures of the previous one (UC-20 A5: no stale values). `retry` asks again.
 */
export function useManagerReport<A extends ReportArea>(area: A, query: ReportQuery | null) {
  return useAsyncResource<ReportOf[A]>(() => managerReportService.get(area, query as ReportQuery), [area, query], query !== null);
}
