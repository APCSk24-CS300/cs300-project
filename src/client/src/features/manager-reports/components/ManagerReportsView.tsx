"use client";

import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { STATUS_LABEL, type ActivityStatus } from "@/features/manager-activities/types/manager-activities";
import { useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { toUserMessage } from "@/libs/error-messages";
import { managerActivityService } from "@/features/manager-activities/services/manager-activity.service";
import { ExportButtons } from "@/features/manager-reports/components/ExportButtons";
import { ManagerTrainingScoreAssistant } from "@/features/manager-reports/components/ManagerTrainingScoreAssistant";
import { useManagerReport } from "@/features/manager-reports/hooks/useManagerReport";
import {
  EMPTY_REPORT_QUERY, REPORT_AREA_LABEL, type ManagerActivitiesReport, type ManagerRegistrationsReport, type ManagerTrainingScoresReport, type ReportArea, type ReportQuery,
} from "@/features/manager-reports/types/manager-reports";

const AREAS: ReportArea[] = ["activities", "registrations", "training-scores"];
const MAX_DAYS = 366;
const DAY = 24 * 3_600_000;

/** What the manager typed, checked on screen: a request is only sent for a period the server would accept (UC-20 A2). */
export function periodErrors(from: string, to: string): { from?: string; to?: string } {
  const out: { from?: string; to?: string } = {};
  if (!from) out.from = msg("managerReports.view.enterFirst");
  if (!to) out.to = msg("managerReports.view.enterLast");
  if (from && to) {
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY;
    if (days < 0) out.to = msg("managerReports.view.order");
    else if (days > MAX_DAYS) out.to = msg("managerReports.view.tooLong", { days: String(MAX_DAYS) });
  }
  return out;
}

/** A bar for the eye only; the number is always in the table beside it. */
function Bar({ value, max }: { value: number; max: number }) {
  const width = max > 0 ? Math.max(value > 0 ? 2 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <span aria-hidden="true" className="block h-3 w-full rounded bg-surface-muted">
      <span className="block h-3 rounded bg-primary" style={{ width: `${width}%` }} />
    </span>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <SurfaceCard className="flex flex-col gap-1 p-5">
      <dt className="text-sm font-medium text-text-muted">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums text-heading">{value}</dd>
    </SurfaceCard>
  );
}

function ActivitiesBody({ report }: { report: ManagerActivitiesReport }) {
  const tm = useMessage();
  const t = useTranslations("managerReports.view");
  if (report.totals.activities === 0) return <EmptyState className="min-h-0" title={t("noActivities")} description={t("noActivitiesDescription")} />;
  const columns: Column<ManagerActivitiesReport["breakdown"][number]>[] = [
    { key: "title", header: t("activity"), cell: (a) => a.title },
    { key: "status", header: t("status"), className: "whitespace-nowrap", cell: (a) => <StatusBadge status={a.status as never} /> },
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label={t("activities")} value={report.totals.activities} />
        <Metric label={t("sessions")} value={report.totals.sessions} />
        {Object.entries(report.byStatus).map(([status, n]) => (
          <Metric key={status} label={tm(STATUS_LABEL[status as ActivityStatus] ?? `${status.charAt(0).toUpperCase()}${status.slice(1)}`)} value={n} />
        ))}
      </dl>
      <DataTable caption={t("inPeriod")} columns={columns} rows={report.breakdown} rowKey={(a) => a.activityId} />
    </div>
  );
}

type RegRow = NonNullable<ManagerRegistrationsReport["breakdown"]>[number];

function RegistrationsBody({ report }: { report: ManagerRegistrationsReport }) {
  const t = useTranslations("managerReports.view");
  const r = report.registrations;
  if (report.breakdown.length === 0) return <EmptyState className="min-h-0" title={t("noActivities")} description={t("noRegistrations")} />;
  const max = Math.max(0, ...report.breakdown.map((b) => b.confirmed));
  const columns: Column<RegRow>[] = [
    { key: "title", header: t("activity"), cell: (b) => b.title },
    { key: "confirmed", header: t("confirmed"), className: "text-right tabular-nums", cell: (b) => b.confirmed },
    { key: "waitlisted", header: t("waitlisted"), className: "text-right tabular-nums", cell: (b) => b.waitlisted },
    { key: "cancelled", header: t("cancelled"), className: "text-right tabular-nums", cell: (b) => b.cancelled },
    { key: "attended", header: t("attended"), className: "text-right tabular-nums", cell: (b) => b.attended ?? 0 },
    { key: "absent", header: t("absent"), className: "text-right tabular-nums", cell: (b) => b.absent ?? 0 },
    { key: "verified", header: t("verified"), className: "text-right tabular-nums", cell: (b) => b.verified ?? 0 },
    { key: "bar", header: t("confirmedShare"), className: "w-40", cell: (b) => <Bar value={b.confirmed} max={max} /> },
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label={t("confirmed")} value={r.confirmed} />
        <Metric label={t("waitlisted")} value={r.waitlisted} />
        <Metric label={t("cancelled")} value={r.cancelled} />
        <Metric label={t("pending")} value={r.pendingApproval} />
        <Metric label={t("rejected")} value={r.rejected} />
        <Metric label={t("attended")} value={report.attendance.attended} />
        <Metric label={t("absent")} value={report.attendance.absent} />
        <Metric label={t("verifiedParticipation")} value={report.participation.verified} />
      </dl>
      <p className="text-sm text-text-muted">{t("separate")}</p>
      <DataTable caption={t("byActivity")} columns={columns} rows={report.breakdown} rowKey={(b) => b.activityId} />
    </div>
  );
}

function ScoresBody({ report }: { report: ManagerTrainingScoresReport }) {
  const t = useTranslations("managerReports.view");
  const { scored,incomplete,unavailable,noRecords,notAssessed } = report.coverage;
  const students = scored+incomplete+unavailable+noRecords+notAssessed;
  if (students === 0) return <EmptyState className="min-h-0" title={t("noStudents")} description={t("noStudentsDescription")} />;
  const max = Math.max(0, ...report.distribution.map((d) => d.students));
  const columns: Column<ManagerTrainingScoresReport["distribution"][number]>[] = [
    { key: "band", header: t("band"), className: "whitespace-nowrap", cell: (d) => d.band },
    { key: "students", header: t("students"), className: "text-right tabular-nums", cell: (d) => d.students },
    { key: "bar", header: t("share"), className: "w-1/2", cell: (d) => <Bar value={d.students} max={max} /> },
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="stagger grid gap-4 sm:grid-cols-2">
        <Metric label={t("students")} value={students} />
        <Metric label={t("awards")} value={report.verifiedAwards} />
      </dl>
      <p className="text-sm text-text-muted">{t("onlyVerified")}</p>
      <p className="text-sm text-text-muted">{t("scoreCoverage",{ ...report.coverage })}</p>
      <DataTable caption={t("distribution")} columns={columns} rows={report.distribution} rowKey={(d) => d.band} />
    </div>
  );
}

function AreaBody({ area, query }: { area: ReportArea; query: ReportQuery }) {
  const t = useTranslations("managerReports.view");
  const activities = useManagerReport("activities", area === "activities" ? query : null);
  const registrations = useManagerReport("registrations", area === "registrations" ? query : null);
  const scores = useManagerReport("training-scores", area === "training-scores" ? query : null);
  const current = area === "activities" ? activities : area === "registrations" ? registrations : scores;
  if (current.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;
  if (current.status === "loading") return <LoadingState label={t("loading")} />;
  if (current.status === "error" || !current.data) {
    return <ErrorState className="min-h-0" title={t("failed")} description={toUserMessage(current.error, "load")} onRetry={current.retry} />;
  }
  return (
    <div className="flex flex-col gap-4">
      <ExportButtons area={area} query={query} />
      {area === "activities" ? <ActivitiesBody report={current.data as ManagerActivitiesReport} /> : null}
      {area === "registrations" ? <RegistrationsBody report={current.data as ManagerRegistrationsReport} /> : null}
      {area === "training-scores" ? <ScoresBody report={current.data as ManagerTrainingScoresReport} /> : null}
      {area === "training-scores" ? <ManagerTrainingScoreAssistant report={current.data as ManagerTrainingScoresReport} query={query} /> : null}
    </div>
  );
}

/**
 * Activity Reports (UC-20): choose a scope (the department, or one activity), a period and a report area; the same figures can be downloaded
 * as CSV or PDF. The period is checked on screen before any request. A failed report shows an error with retry and no figures; an empty
 * period shows zeros and a clear message, never an estimate.
 */
export function ManagerReportsView() {
  const tm = useMessage();
  const t = useTranslations("managerReports.view");
  const lookups = useAsyncResource(async () => {
    const [organizations, activities] = await Promise.all([managerActivityService.organizations(), managerActivityService.list({ page: 1, limit: 100 })]);
    return { organizations, activities: activities.items };
  }, []);
  const [draft, setDraft] = useState<ReportQuery>(EMPTY_REPORT_QUERY);
  const [applied, setApplied] = useState<ReportQuery | null>(null);
  const [area, setArea] = useState<ReportArea>("activities");
  const [errors, setErrors] = useState<{ from?: string; to?: string; organizationId?: string; activityId?: string }>({});

  if (lookups.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;
  if (lookups.status === "loading") return <LoadingState label={t("loadingFilters")} />;
  if (lookups.status === "error" || !lookups.data) {
    return <ErrorState className="min-h-0" title={t("filtersFailed")} description={toUserMessage(lookups.error, "load")} onRetry={lookups.retry} />;
  }
  const { organizations, activities } = lookups.data;
  if (organizations.length === 0) {
    return <EmptyState title={t("noDepartment")} description={t("noDepartmentDescription")} />;
  }
  const set = (key: keyof ReportQuery) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  function apply(event: FormEvent) {
    event.preventDefault();
    const next = { ...draft, organizationId: draft.organizationId || (organizations.length === 1 ? organizations[0]!.organizationId : "") };
    const found: typeof errors = periodErrors(next.from, next.to);
    if (next.scope === "department" && !next.organizationId) found.organizationId = msg("managerReports.view.chooseDepartment");
    if (next.scope === "activity" && !next.activityId) found.activityId = msg("managerReports.view.chooseActivity");
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setApplied(next);
  }

  return (
    <div className="flex flex-col gap-6">
      <SurfaceCard className="p-6">
        <form onSubmit={apply} noValidate aria-label={t("filters")} className="flex flex-col gap-4">
          <fieldset className="flex flex-wrap gap-6">
            <legend className="mb-1.5 text-[0.9375rem] font-semibold text-heading">{t("scope")}</legend>
            <label className="flex cursor-pointer items-center gap-2 text-[0.9375rem] text-text">
              <input type="radio" className="accent-primary" name="scope" value="department" checked={draft.scope === "department"} onChange={() => setDraft((d) => ({ ...d, scope: "department" }))} />
              {t("myDepartment")}
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[0.9375rem] text-text">
              <input type="radio" className="accent-primary" name="scope" value="activity" checked={draft.scope === "activity"} onChange={() => setDraft((d) => ({ ...d, scope: "activity" }))} />
              {t("oneActivity")}
            </label>
          </fieldset>
          <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {draft.scope === "department" ? (
              <FormField label={t("department")} size="comfortable" hideRequirementBadge error={errors.organizationId}>
                <Select value={draft.organizationId || (organizations.length === 1 ? organizations[0]!.organizationId : "")} onChange={set("organizationId")} options={organizations.map((o) => ({ value: o.organizationId, label: o.name }))} placeholder={t("choose")} />
              </FormField>
            ) : (
              <FormField label={t("activity")} size="comfortable" hideRequirementBadge error={errors.activityId}>
                <Select value={draft.activityId} onChange={set("activityId")} options={activities.map((a) => ({ value: a.activityId, label: a.title }))} placeholder={t("choose")} />
              </FormField>
            )}
            <FormField label={t("from")} size="comfortable" hideRequirementBadge error={errors.from}>
              <TextInput type="date" value={draft.from} onChange={set("from")} />
            </FormField>
            <FormField label={t("to")} size="comfortable" hideRequirementBadge error={errors.to}>
              <TextInput type="date" value={draft.to} onChange={set("to")} />
            </FormField>
            <div className="flex items-start lg:pt-7">
              <Button type="submit">{t("show")}</Button>
            </div>
          </div>
        </form>
      </SurfaceCard>

      {applied === null ? (
        <EmptyState className="min-h-0" title={t("start")} description={t("startDescription")} />
      ) : (
        <section aria-label={t("report")} className="flex flex-col gap-4">
          <div role="tablist" aria-label={t("areas")} className="flex flex-wrap gap-2 border-b border-divider">
            {AREAS.map((a) => (
              <button
                key={a}
                type="button"
                role="tab"
                aria-selected={area === a}
                onClick={() => setArea(a)}
                className={`-mb-px min-h-11 border-b-2 px-4 py-2 text-[0.9375rem] font-semibold transition-colors ${area === a ? "border-primary text-primary" : "border-transparent text-text-muted hover:text-heading"}`}
              >
                {tm(REPORT_AREA_LABEL[a])}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={tm(REPORT_AREA_LABEL[area])} key={area} className="animate-fade-in">
            <AreaBody key={`${area}-${JSON.stringify(applied)}`} area={area} query={applied} />
          </div>
        </section>
      )}
    </div>
  );
}
