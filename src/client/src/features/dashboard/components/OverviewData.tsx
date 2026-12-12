"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import Link from "next/link";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { registrationService } from "@/features/registrations/services/registration.service";
import { adminReportsService } from "@/features/admin-reports/services/admin-reports.service";
import { isEmptyReport, type ReportArea, type ReportData, type ReportFilters } from "@/features/admin-reports/types/admin-reports";
import type { OverviewCard, OverviewCardState, OverviewPeriod } from "@/features/dashboard/types";
import type { RoleCode } from "@/libs/roles";
import { projectAdminActivities, projectAdminRegistrations, projectAdminTrainingScores, projectManagerOverview, projectStudentOverview } from "@/features/dashboard/model/overview";
import { dashboardHref } from "@/features/dashboard/model/overview-links";

function SummaryCard({ role, card }: { role: RoleCode; card: OverviewCard }) {
  const t = useTranslations("dashboard.overview");
  const href = dashboardHref(role, card.id);
  const dateBasisLabel = card.dateBasis === "registration-date" ? t("registrationDate") : card.dateBasis === "session-start" ? t("sessionStart") : card.dateBasis === "activity-start" ? t("activityStart") : card.dateBasis === "report-period" ? t("reportPeriod") : null;
  return (
    <article className="flex min-h-40 flex-col justify-between rounded-card border border-divider bg-surface p-5 shadow-card">
      <div>
        <h3 className="text-base font-semibold text-heading">{card.title}</h3>
        <p className="mt-3 text-3xl font-bold tabular-nums text-primary">{card.value}</p>
        <p className="mt-1 text-sm text-text-muted">{card.detail}</p>
        {dateBasisLabel ? <p className="mt-1 text-xs text-text-muted">{t("dateBasis", { basis: dateBasisLabel })}</p> : null}
      </div>
      {href ? <Link className="mt-4 text-sm font-semibold text-primary hover:underline" href={href}>{t("details")}</Link> : null}
    </article>
  );
}

function ResourceCards<T>({ role, resource, cards, unavailable }: { role: RoleCode; resource: Resource<T>; cards: (data: T) => OverviewCard[]; unavailable: string }) {
  const t = useTranslations("dashboard.overview");
  const state: OverviewCardState = resource.status;
  if (state === "loading") return <p role="status" className="text-sm text-text-muted">{t("loading", { resource: unavailable })}</p>;
  if (state === "forbidden") return <p role="status" className="text-sm text-text-muted">{t("forbidden", { resource: unavailable })}</p>;
  if (state === "error" || resource.data === null) {
    return <div className="rounded-card border border-divider bg-surface p-5 text-sm text-text-muted"><p>{t("failed", { resource: unavailable })}</p><button type="button" className="mt-2 font-semibold text-primary hover:underline" onClick={resource.retry}>{t("retry")}</button></div>;
  }
  return <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">{cards(resource.data).map(card => <SummaryCard key={card.title} role={role} card={card} />)}</div>;
}

function StaticUnavailableCard({ role, title, description, destination }: { role: RoleCode; title: string; description: string; destination: OverviewCard["id"] }) {
  const t = useTranslations("dashboard.overview");
  const href = dashboardHref(role, destination);
  const state: OverviewCardState = "unavailable";
  return <article data-state={state} className="flex min-h-40 flex-col justify-between rounded-card border border-divider bg-surface p-5 shadow-card"><div><h3 className="text-base font-semibold text-heading">{title}</h3><p className="mt-3 text-sm text-text-muted">{description}</p></div>{href ? <Link className="mt-4 text-sm font-semibold text-primary hover:underline" href={href}>{t("details")}</Link> : null}</article>;
}

function StudentOverview({ role, period }: { role: RoleCode; period: OverviewPeriod }) {
  const t = useTranslations("dashboard.overview");
  const resource = useAsyncResource(() => registrationService.listMyRegistrations(), ["student-overview"]);
  return <div className="space-y-3.5">
    <ResourceCards role={role} resource={resource} unavailable={t("registrationSummaries")} cards={rows => {
      const metrics = projectStudentOverview(rows, period);
      return [
        { id: "calendar", title: t("upcoming"), value: String(metrics.upcoming), detail: t("upcomingDetail"), dateBasis: "session-start" },
        { id: "registrations", title: t("registrationStates"), value: t("confirmed", { count: metrics.confirmed }), detail: t("studentStates", { waitlisted: metrics.waitlisted, pending: metrics.pending, cancelled: metrics.cancelled, rejected: metrics.rejected }), dateBasis: "registration-date" },
      ];
    }} />
    <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4"><StaticUnavailableCard role={role} title={t("scoreRequests")} description={t("scoreRequestsUnavailable")} destination="registrations" /></div>
  </div>;
}

function ManagerOverview({ role, period }: { role: RoleCode; period: OverviewPeriod }) {
  const t = useTranslations("dashboard.overview");
  const resource = useAsyncResource(() => registrationService.listManagedActivities(), ["manager-overview"]);
  return <div className="space-y-3.5">
    <ResourceCards role={role} resource={resource} unavailable={t("activitySummaries")} cards={rows => {
      const metrics = projectManagerOverview(rows, period);
      return [
        { id: "activities", title: t("myActivities"), value: String(metrics.activities), detail: t("myActivitiesDetail"), dateBasis: "activity-start" },
        { id: "registrations", title: t("registrationStates"), value: t("confirmed", { count: metrics.confirmed }), detail: t("managerStates", { waitlisted: metrics.waitlisted, cancelled: metrics.cancelled }) },
        { id: "activities", title: t("upcoming"), value: String(metrics.upcoming), detail: t("managerUpcoming"), dateBasis: "activity-start" },
      ];
    }} />
    <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4"><StaticUnavailableCard role={role} title={t("pendingVerification")} description={t("verificationUnavailable")} destination="reports" /></div>
  </div>;
}

function AdminReportCards({ role, area, filters, unavailable, cards }: { role: RoleCode; area: ReportArea; filters: ReportFilters; unavailable: string; cards: (report: ReportData) => OverviewCard[] }) {
  const resource = useAsyncResource(() => adminReportsService.getReport(area, filters), [area, filters]);
  return <ResourceCards role={role} resource={resource} unavailable={unavailable} cards={cards} />;
}

function AdminOverview({ role, period }: { role: RoleCode; period: OverviewPeriod }) {
  const t = useTranslations("dashboard.overview");
  const year = period.kind === "year" ? period.year : null;
  const filters: ReportFilters = { semesterId: "", organizationId: "", from: year === null ? "" : `${year}-01-01`, to: year === null ? "" : `${year}-12-31` };
  return <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
    <AdminReportCards role={role} area="activities" filters={filters} unavailable={t("activityParticipationSummaries")} cards={report => {
      if (report.area !== "activities") return [];
      const metrics = projectAdminActivities(report.data);
      const empty = isEmptyReport(report);
      return [
        { id: "reports", title: t("systemActivities"), value: String(metrics.activities), detail: empty ? t("noActivities") : t("activitiesDetail"), dateBasis: "report-period" },
        { id: "reports", title: t("verified"), value: String(metrics.verified), detail: empty ? t("noVerified") : t("verifiedOnly"), dateBasis: "report-period" },
      ];
    }} />
    <AdminReportCards role={role} area="registrations" filters={filters} unavailable={t("registrationSummary")} cards={report => {
      if (report.area !== "registrations") return [];
      const metrics = projectAdminRegistrations(report.data);
      return [{ id: "reports", title: t("registrationStates"), value: t("confirmed", { count: metrics.confirmed }), detail: isEmptyReport(report) ? t("noRegistrations") : t("managerStates", { waitlisted: metrics.waitlisted, cancelled: metrics.cancelled }), dateBasis: "report-period" }];
    }} />
    <AdminReportCards role={role} area="training-scores" filters={filters} unavailable={t("trainingScoreSummary")} cards={report => {
      if (report.area !== "training-scores") return [];
      const metrics = projectAdminTrainingScores(report.data);
      const empty = isEmptyReport(report);
      return [{ id: "reports", title: t("averageScore"), value: metrics.averageScore === null ? t("noScore") : String(metrics.averageScore), detail: empty ? t("noStudents") : t("students", { count: metrics.totalStudents }), dateBasis: "report-period" }];
    }} />
  </div>;
}

export function OverviewData({ role }: { role: RoleCode }) {
  const t = useTranslations("dashboard.overview");
  const [year, setYear] = useState<number | null>(new Date().getFullYear());
  const period: OverviewPeriod = year === null ? { kind: "all" } : { kind: "year", year };
  return <section aria-labelledby="overview-heading">
    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
      <h2 id="overview-heading" className="text-xl font-semibold text-heading">{t("overview")}</h2>
      <label className="flex items-center gap-2 text-sm text-text-muted">{t("reportPeriod")}
        <select aria-label={t("reportPeriod")} className="rounded-lg border border-divider bg-surface px-2 py-1 text-heading" value={year ?? "all"} onChange={event => setYear(event.target.value === "all" ? null : Number(event.target.value))}>
          <option value={new Date().getFullYear()}>{t("thisYear")}</option><option value="all">{t("allRecords")}</option>
        </select>
      </label>
    </div>
    <p className="mb-3 text-sm text-text-muted">{t("basisNote")}</p>
    {role === "student" ? <StudentOverview role={role} period={period} /> : role === "manager" ? <ManagerOverview role={role} period={period} /> : <AdminOverview role={role} period={period} />}
  </section>;
}
