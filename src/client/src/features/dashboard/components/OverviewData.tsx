"use client";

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
  const href = dashboardHref(role, card.id);
  const dateBasisLabel = card.dateBasis === "registration-date" ? "Registration date" : card.dateBasis === "session-start" ? "Session start" : card.dateBasis === "activity-start" ? "Activity start" : card.dateBasis === "report-period" ? "Reporting period" : null;
  return (
    <article className="flex min-h-40 flex-col justify-between rounded-card border border-divider bg-surface p-5 shadow-card">
      <div>
        <h3 className="text-base font-semibold text-heading">{card.title}</h3>
        <p className="mt-3 text-3xl font-bold tabular-nums text-primary">{card.value}</p>
        <p className="mt-1 text-sm text-text-muted">{card.detail}</p>
        {dateBasisLabel ? <p className="mt-1 text-xs text-text-muted">Date basis: {dateBasisLabel}</p> : null}
      </div>
      {href ? <Link className="mt-4 text-sm font-semibold text-primary hover:underline" href={href}>View details →</Link> : null}
    </article>
  );
}

function ResourceCards<T>({ role, resource, cards, unavailable }: { role: RoleCode; resource: Resource<T>; cards: (data: T) => OverviewCard[]; unavailable: string }) {
  const state: OverviewCardState = resource.status;
  if (state === "loading") return <p role="status" className="text-sm text-text-muted">Loading {unavailable}…</p>;
  if (state === "forbidden") return <p role="status" className="text-sm text-text-muted">You do not have permission to view {unavailable}.</p>;
  if (state === "error" || resource.data === null) {
    return <div className="rounded-card border border-divider bg-surface p-5 text-sm text-text-muted"><p>{unavailable} could not be loaded.</p><button type="button" className="mt-2 font-semibold text-primary hover:underline" onClick={resource.retry}>Retry</button></div>;
  }
  return <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">{cards(resource.data).map(card => <SummaryCard key={card.title} role={role} card={card} />)}</div>;
}

function StaticUnavailableCard({ role, title, description, destination }: { role: RoleCode; title: string; description: string; destination: OverviewCard["id"] }) {
  const href = dashboardHref(role, destination);
  const state: OverviewCardState = "unavailable";
  return <article data-state={state} className="flex min-h-40 flex-col justify-between rounded-card border border-divider bg-surface p-5 shadow-card"><div><h3 className="text-base font-semibold text-heading">{title}</h3><p className="mt-3 text-sm text-text-muted">{description}</p></div>{href ? <Link className="mt-4 text-sm font-semibold text-primary hover:underline" href={href}>View details →</Link> : null}</article>;
}

function StudentOverview({ role, period }: { role: RoleCode; period: OverviewPeriod }) {
  const resource = useAsyncResource(() => registrationService.listMyRegistrations(), ["student-overview"]);
  return <div className="space-y-3.5">
    <ResourceCards role={role} resource={resource} unavailable="Registration summaries" cards={rows => {
      const metrics = projectStudentOverview(rows, period);
      return [
        { id: "calendar", title: "Upcoming activities", value: String(metrics.upcoming), detail: "Confirmed registrations with a future session in the selected period", dateBasis: "session-start" },
        { id: "registrations", title: "Registration states", value: `${metrics.confirmed} confirmed`, detail: `${metrics.waitlisted} waitlisted · ${metrics.pending} pending · ${metrics.cancelled} cancelled · ${metrics.rejected} rejected`, dateBasis: "registration-date" },
      ];
    }} />
    <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4"><StaticUnavailableCard role={role} title="Training score and requests" description="Verified score and request summaries are unavailable until an authoritative student source is provided." destination="registrations" /></div>
  </div>;
}

function ManagerOverview({ role, period }: { role: RoleCode; period: OverviewPeriod }) {
  const resource = useAsyncResource(() => registrationService.listManagedActivities(), ["manager-overview"]);
  return <div className="space-y-3.5">
    <ResourceCards role={role} resource={resource} unavailable="Activity summaries" cards={rows => {
      const metrics = projectManagerOverview(rows, period);
      return [
        { id: "activities", title: "My activities", value: String(metrics.activities), detail: "Activities in your management scope by activity start date", dateBasis: "activity-start" },
        { id: "registrations", title: "Registration states", value: `${metrics.confirmed} confirmed`, detail: `${metrics.waitlisted} waitlisted · ${metrics.cancelled} cancelled` },
        { id: "activities", title: "Upcoming activities", value: String(metrics.upcoming), detail: "Future activities in your scope and selected period", dateBasis: "activity-start" },
      ];
    }} />
    <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4"><StaticUnavailableCard role={role} title="Pending verifications" description="Verification summaries are unavailable until an authoritative manager source is provided." destination="reports" /></div>
  </div>;
}

function AdminReportCards({ role, area, filters, unavailable, cards }: { role: RoleCode; area: ReportArea; filters: ReportFilters; unavailable: string; cards: (report: ReportData) => OverviewCard[] }) {
  const resource = useAsyncResource(() => adminReportsService.getReport(area, filters), [area, filters]);
  return <ResourceCards role={role} resource={resource} unavailable={unavailable} cards={cards} />;
}

function AdminOverview({ role, period }: { role: RoleCode; period: OverviewPeriod }) {
  const year = period.kind === "year" ? period.year : null;
  const filters: ReportFilters = { semesterId: "", organizationId: "", from: year === null ? "" : `${year}-01-01`, to: year === null ? "" : `${year}-12-31` };
  return <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
    <AdminReportCards role={role} area="activities" filters={filters} unavailable="Activity and participation summaries" cards={report => {
      if (report.area !== "activities") return [];
      const metrics = projectAdminActivities(report.data);
      const empty = isEmptyReport(report);
      return [
        { id: "reports", title: "System activities", value: String(metrics.activities), detail: empty ? "No activities in the reporting period" : "Activities in the reporting period", dateBasis: "report-period" },
        { id: "reports", title: "Verified participation", value: String(metrics.verified), detail: empty ? "No verified participation in the reporting period" : "Verified attendance only", dateBasis: "report-period" },
      ];
    }} />
    <AdminReportCards role={role} area="registrations" filters={filters} unavailable="Registration summary" cards={report => {
      if (report.area !== "registrations") return [];
      const metrics = projectAdminRegistrations(report.data);
      return [{ id: "reports", title: "Registration states", value: `${metrics.confirmed} confirmed`, detail: isEmptyReport(report) ? "No registrations in the reporting period" : `${metrics.waitlisted} waitlisted · ${metrics.cancelled} cancelled`, dateBasis: "report-period" }];
    }} />
    <AdminReportCards role={role} area="training-scores" filters={filters} unavailable="Training score summary" cards={report => {
      if (report.area !== "training-scores") return [];
      const metrics = projectAdminTrainingScores(report.data);
      const empty = isEmptyReport(report);
      return [{ id: "reports", title: "Average training score", value: metrics.averageScore === null ? "No score data" : String(metrics.averageScore), detail: empty ? "No students with verified scores in the reporting period" : `${metrics.totalStudents} students in the reporting period`, dateBasis: "report-period" }];
    }} />
  </div>;
}

export function OverviewData({ role }: { role: RoleCode }) {
  const [year, setYear] = useState<number | null>(new Date().getFullYear());
  const period: OverviewPeriod = year === null ? { kind: "all" } : { kind: "year", year };
  return <section aria-labelledby="overview-heading">
    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
      <h2 id="overview-heading" className="text-xl font-semibold text-heading">Overview</h2>
      <label className="flex items-center gap-2 text-sm text-text-muted">Reporting period
        <select aria-label="Reporting period" className="rounded-lg border border-divider bg-surface px-2 py-1 text-heading" value={year ?? "all"} onChange={event => setYear(event.target.value === "all" ? null : Number(event.target.value))}>
          <option value={new Date().getFullYear()}>This year</option><option value="all">All available records</option>
        </select>
      </label>
    </div>
    <p className="mb-3 text-sm text-text-muted">Registration counts use registration date; upcoming sessions use session start date. Manager activity counts use activity start date.</p>
    {role === "student" ? <StudentOverview role={role} period={period} /> : role === "manager" ? <ManagerOverview role={role} period={period} /> : <AdminOverview role={role} period={period} />}
  </section>;
}
