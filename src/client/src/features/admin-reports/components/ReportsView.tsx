"use client";

import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { toUserMessage } from "@/libs/error-messages";
import { OrganizationSelect, SemesterSelect } from "@/features/admin-lookups/components/LookupSelect";
import { useReport } from "@/features/admin-reports/hooks/useReport";
import {
  EMPTY_REPORT_FILTERS,
  REPORT_AREA_LABEL,
  filterError,
  isEmptyReport,
  type ReportArea,
  type ReportData,
  type ReportFilters,
} from "@/features/admin-reports/types/admin-reports";

const AREAS: ReportArea[] = ["activities", "registrations", "training-scores"];

/** A horizontal bar: purely visual (the numbers are always in the table next to it). */
function Bar({ value, max, className = "bg-primary" }: { value: number; max: number; className?: string }) {
  const width = max > 0 ? Math.max(value > 0 ? 2 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <span aria-hidden="true" className="block h-3 w-full rounded bg-surface-muted">
      <span className={`block h-3 rounded ${className}`} style={{ width: `${width}%` }} />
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

function Breakdown({ title, rows }: { title: string; rows: { key: string; label: string; count: number }[] }) {
  const t = useTranslations("adminReports.view");
  const max = Math.max(0, ...rows.map((r) => r.count));
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-lg border border-divider bg-surface p-5 shadow-xs">
      <h3 className="text-base font-semibold text-heading">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="py-1.5 pr-3 font-medium">{t("name")}</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">{t("activities")}</th>
              <th scope="col" className="w-1/3 py-1.5 font-medium"><span className="sr-only">{t("share")}</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-divider">
                <th scope="row" className="py-2 pr-3 font-normal">{r.label}</th>
                <td className="py-2 pr-3 text-right tabular-nums">{r.count}</td>
                <td className="py-2"><Bar value={r.count} max={max} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const STATUS_CODES = ["draft", "published", "ongoing", "completed", "cancelled"] as const;
const isStatusCode = (code: string): code is (typeof STATUS_CODES)[number] => (STATUS_CODES as readonly string[]).includes(code);

function ActivitiesBody({ report }: { report: Extract<ReportData, { area: "activities" }> }) {
  const t = useTranslations("adminReports.view");
  const tStatus = useTranslations("adminReports.statusCode");
  const { totals, byStatus, byCategory, byOrganization } = report.data;
  // A status code the app does not know is shown as the server sent it.
  const statusText = (code: string) => (isStatusCode(code) ? tStatus(code) : code);
  return (
    <div className="flex flex-col gap-6">
      <dl className="stagger grid grid-cols-2 gap-3 md:grid-cols-3">
        <Metric label={t("activities")} value={totals.activities} />
        <Metric label={t("published")} value={totals.published} />
        <Metric label={t("completed")} value={totals.completed} />
        <Metric label={t("cancelled")} value={totals.cancelled} />
        <Metric label={t("confirmedRegistrations")} value={totals.registrationsConfirmed} />
        <Metric label={t("verified")} value={totals.verifiedParticipations} />
      </dl>
      <div className="grid gap-6 lg:grid-cols-3">
        <Breakdown title={t("byStatus")} rows={byStatus.map((s) => ({ key: s.status, label: statusText(s.status), count: s.count }))} />
        <Breakdown title={t("byCategory")} rows={byCategory.map((c) => ({ key: c.categoryId, label: c.name, count: c.count }))} />
        <Breakdown title={t("byOrganization")} rows={byOrganization.map((o) => ({ key: o.organizationId, label: o.name, count: o.count }))} />
      </div>
    </div>
  );
}

function RegistrationsBody({ report }: { report: Extract<ReportData, { area: "registrations" }> }) {
  const t = useTranslations("adminReports.view");
  const { totals, weekly } = report.data;
  const max = Math.max(0, ...weekly.map((w) => w.confirmed + w.waitlisted + w.cancelled));
  return (
    <div className="flex flex-col gap-6">
      <dl className="stagger grid grid-cols-3 gap-3">
        <Metric label={t("confirmed")} value={totals.confirmed} />
        <Metric label={t("waitlisted")} value={totals.waitlisted} />
        <Metric label={t("cancelled")} value={totals.cancelled} />
      </dl>
      <p className="text-sm text-text-muted">{t("separateNote")}</p>
      <div className="overflow-x-auto rounded-lg border border-divider bg-surface p-5 shadow-xs">
        <table className="w-full min-w-[480px] text-left text-sm">
          <caption className="sr-only">{t("perWeek")}</caption>
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="py-1.5 pr-3 font-medium">{t("weekStarting")}</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">{t("confirmed")}</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">{t("waitlisted")}</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">{t("cancelled")}</th>
              <th scope="col" className="w-1/3 py-1.5 font-medium"><span className="sr-only">{t("volume")}</span></th>
            </tr>
          </thead>
          <tbody>
            {weekly.map((w) => (
              <tr key={w.weekStart} className="border-t border-divider">
                <th scope="row" className="py-2 pr-3 font-normal tabular-nums">{w.weekStart}</th>
                <td className="py-2 pr-3 text-right tabular-nums">{w.confirmed}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{w.waitlisted}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{w.cancelled}</td>
                <td className="py-2"><Bar value={w.confirmed + w.waitlisted + w.cancelled} max={max} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ScoresBody({ report }: { report: Extract<ReportData, { area: "training-scores" }> }) {
  const t = useTranslations("adminReports.view");
  const { totalStudents, averageScore, distribution, coverage } = report.data;
  const max = Math.max(0, ...distribution.map((b) => b.studentCount));
  return (
    <div className="flex flex-col gap-6">
      <dl className="stagger grid grid-cols-2 gap-3">
        <Metric label={t("students")} value={totalStudents} />
        <Metric label={t("averageScore")} value={averageScore ?? "—"} />
      </dl>
      <p className="text-sm text-text-muted">{t("bandNote")}</p>
      <p className="text-sm text-text-muted">{t("scoreCoverage",{ ...coverage })}</p>
      <div className="overflow-x-auto rounded-lg border border-divider bg-surface p-5 shadow-xs">
        <table className="w-full min-w-[420px] text-left text-sm">
          <caption className="sr-only">{t("perBand")}</caption>
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="py-1.5 pr-3 font-medium">{t("scoreBand")}</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">{t("students")}</th>
              <th scope="col" className="w-1/2 py-1.5 font-medium"><span className="sr-only">{t("share")}</span></th>
            </tr>
          </thead>
          <tbody>
            {distribution.map((b) => (
              <tr key={b.range} className="border-t border-divider">
                <th scope="row" className="py-2 pr-3 font-normal tabular-nums">{b.range}</th>
                <td className="py-2 pr-3 text-right tabular-nums">{b.studentCount}</td>
                <td className="py-2"><Bar value={b.studentCount} max={max} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * System Reports (UC-31): pick an area and optional filters, then read the figures. Read-only: there are no actions on the
 * data. An invalid date range is explained before a request is made (A2), no matching data is a zero-data state (A3), and a
 * failed load shows an error with a retry, never earlier figures (A5).
 */
export function ReportsView() {
  const tm = useMessage();
  const t = useTranslations("adminReports.view");
  const [area, setArea] = useState<ReportArea>("activities");
  const [draft, setDraft] = useState<ReportFilters>(EMPTY_REPORT_FILTERS);
  const [applied, setApplied] = useState<ReportFilters>(EMPTY_REPORT_FILTERS);
  const [submitted, setSubmitted] = useState(false);
  const report = useReport(area, applied);
  const rangeError = filterError(draft);

  if (report.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;

  function apply(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (rangeError) return;
    setApplied({ ...draft });
  }

  function clear() {
    setDraft(EMPTY_REPORT_FILTERS);
    setApplied(EMPTY_REPORT_FILTERS);
    setSubmitted(false);
  }

  const set = (key: keyof ReportFilters) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label={t("area")} className="flex flex-wrap gap-2">
        {AREAS.map((a) => (
          <Button key={a} type="button" variant={a === area ? "primary" : "outline"} aria-pressed={a === area} onClick={() => setArea(a)}>
            {tm(REPORT_AREA_LABEL[a])}
          </Button>
        ))}
      </div>

      <form aria-label={t("filters")} onSubmit={apply} noValidate className="grid items-start gap-4 rounded-2xl border border-divider bg-surface p-4 shadow-xs md:grid-cols-4">
        <SemesterSelect hideRequirementBadge allLabel={t("allSemesters")} value={draft.semesterId} onChange={(v) => setDraft((d) => ({ ...d, semesterId: v }))} />
        <FormField label={t("from")} size="comfortable" hideRequirementBadge>
          <TextInput type="date" value={draft.from} onChange={set("from")} />
        </FormField>
        <FormField label={t("to")} size="comfortable" hideRequirementBadge error={submitted ? tm(rangeError) : undefined}>
          <TextInput type="date" value={draft.to} onChange={set("to")} />
        </FormField>
        <OrganizationSelect hideRequirementBadge allLabel={t("allOrganizations")} value={draft.organizationId} onChange={(v) => setDraft((d) => ({ ...d, organizationId: v }))} />
        <div className="flex flex-wrap gap-3 md:col-span-4">
          <Button type="submit">{t("apply")}</Button>
          <Button type="button" variant="outline" onClick={clear}>{t("clear")}</Button>
        </div>
      </form>

      <section aria-label={tm(REPORT_AREA_LABEL[area])} aria-busy={report.status === "loading"} className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold text-heading">{tm(REPORT_AREA_LABEL[area])}</h2>
        {report.status === "loading" ? <LoadingState label={t("loading")} /> : null}
        {report.status === "error" ? (
          <ErrorState className="min-h-0" title={t("loadFailed")} description={toUserMessage(report.error, "load")} onRetry={report.retry} />
        ) : null}
        {report.status === "success" && report.data ? (
          isEmptyReport(report.data) ? (
            <EmptyState className="min-h-0" title={t("noData")} description={t("noDataDescription")} />
          ) : report.data.area === "activities" ? (
            <ActivitiesBody report={report.data} />
          ) : report.data.area === "registrations" ? (
            <RegistrationsBody report={report.data} />
          ) : (
            <ScoresBody report={report.data} />
          )
        ) : null}
      </section>
    </div>
  );
}
