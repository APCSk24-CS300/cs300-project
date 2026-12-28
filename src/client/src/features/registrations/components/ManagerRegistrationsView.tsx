"use client";

import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useMessages, useLocale } from "next-intl";
import { useTranslations } from "next-intl";
import { useMemo, useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { Select } from "@/components/ui/Select";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput, inputClasses } from "@/components/ui/TextInput";
import { RegistrationStatusBadge } from "@/features/registrations/components/RegistrationBadges";
import { useActivityRegistrations } from "@/features/registrations/hooks/useActivityRegistrations";
import { useManagedActivities } from "@/features/registrations/hooks/useManagedActivities";
import { toRegistrationProblem } from "@/features/registrations/mappers/registration.mapper";
import { formatDateTime } from "@/features/registrations/mappers/registration.format";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type {
  ManagerRegistration,
  ManagerRegistrationFilters,
  ManagerStatusFilter,
} from "@/features/registrations/types/registration";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/libs/cn";
import { getDashboardPath } from "@/libs/navigation";


const REASON_MAX = 500;

const STATUS_OPTIONS = [
  { value: "confirmed", label: msg("registrations.status.confirmed") },
  { value: "waitlisted", label: msg("registrations.status.waitlisted") },
  { value: "cancelled", label: msg("registrations.status.cancelled") },
];

function CancelDialog({ target, service, onClose, onDone }: {
  target: ManagerRegistration | null;
  service: RegistrationService;
  onClose: () => void;
  onDone: (messages: string[]) => void;
}) {
  const t = useTranslations("registrations.manager");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setReason("");
    setError(null);
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(msg("registrations.manager.enterReason"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await service.cancelAsManager(target.id, trimmed);
      const what = msg(result.outcome === "removed" ? "registrations.manager.removed" : "registrations.manager.cancelledNotice", { name: target.student.fullName });
      const promoted = result.promotedCount > 0 ? msg("registrations.manager.promoted", { count: String(result.promotedCount) }) : null;
      setReason("");
      onDone(promoted ? [what, promoted] : [what]);
    } catch (err) {
      const problem = toRegistrationProblem(err);
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={target !== null}
      title={target?.status === "waitlisted" ? t("removeTitle") : t("cancelTitle")}
      description={target ? t("dialogDescription", { name: target.student.fullName, id: target.student.id }) : undefined}
      onClose={close}
    >
      <form className="mt-4 flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
        <FormField label={t("reason")} required size="comfortable" error={error ?? undefined} hint={t("upTo", { max: String(REASON_MAX) })}>
          <textarea
            className={cn(inputClasses, "h-28 py-3")}
            value={reason}
            maxLength={REASON_MAX}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
        <div className="flex justify-end gap-3">
          <Button variant="activity" onClick={close}>
            {t("back")}
          </Button>
          <Button type="submit" variant="danger" isLoading={busy}>
            {target?.status === "waitlisted" ? t("remove") : t("cancelTitle")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** UC-14: registrations of the manager's activities, with filters and audited cancellation. */
export function ManagerRegistrationsView({ service = registrationService }: { service?: RegistrationService }) {
  const locale = useLocale();
  const t = useTranslations("registrations.manager");
  const tm = useMessage();
  const content = useMessages().registrations.content;
  const COPY = content.manager;
  const { user } = useAuth();
  const activities = useManagedActivities(service);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [status, setStatus] = useState<ManagerStatusFilter | "">("");
  const [facultyId, setFacultyId] = useState("");
  const [year, setYear] = useState("");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [target, setTarget] = useState<ManagerRegistration | null>(null);
  const [notice, setNotice] = useState<string[] | null>(null);

  const activityId = chosenId ?? activities.activities[0]?.id ?? null;
  const filters = useMemo<ManagerRegistrationFilters>(() => ({
    status: status || undefined,
    facultyId: facultyId || undefined,
    enrollmentYear: year ? Number(year) : undefined,
    q: appliedSearch || undefined,
  }), [status, facultyId, year, appliedSearch]);
  const all = useActivityRegistrations(activityId, {}, service);
  const filtered = useActivityRegistrations(activityId, filters, service);

  const facultyOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of all.list?.items ?? []) seen.set(r.student.facultyId, r.student.facultyName);
    return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all.list]);
  const yearOptions = useMemo(() => {
    const years = new Set((all.list?.items ?? []).map((r) => r.student.enrollmentYear));
    return [...years].sort((a, b) => b - a).map((y) => ({ value: String(y), label: String(y) }));
  }, [all.list]);

  if (activities.status === "loading") return <LoadingState label={t("loading")} />;
  if (activities.status === "forbidden") return <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  if (activities.status === "error") {
    return <ErrorState title={COPY.errorTitle} description={COPY.errorDescription} retryLabel={content.retry} onRetry={activities.reload} />;
  }
  if (activities.status === "empty") return <EmptyState title={COPY.noActivitiesTitle} description={COPY.noActivitiesDescription} />;

  const activity = all.list?.activity ?? activities.activities.find((a) => a.id === activityId) ?? null;

  function resetFilters() {
    setStatus("");
    setFacultyId("");
    setYear("");
    setSearch("");
    setAppliedSearch("");
  }

  const columns: Column<ManagerRegistration>[] = [
    {
      key: "student",
      header: t("student"),
      cell: (r) => (
        <div>
          <p className="font-medium">{r.student.fullName}</p>
          <p className="text-sm text-text-muted">
            {r.student.id} · {r.student.email}
          </p>
        </div>
      ),
    },
    { key: "faculty", header: t("faculty"), cell: (r) => <span className="text-sm">{r.student.facultyName}</span> },
    { key: "year", header: t("year"), cell: (r) => r.student.enrollmentYear },
    { key: "status", header: t("status"), cell: (r) => <RegistrationStatusBadge status={r.status} queuePosition={r.queuePosition} /> },
    { key: "registered", header: t("registered"), cell: (r) => <span className="text-sm">{formatDateTime(r.registeredAt, locale)}</span> },
    { key: "sessions", header: t("sessions"), cell: (r) => r.sessions.length },
    {
      key: "actions",
      header: t("actions"),
      cell: (r) =>
        (r.status === "confirmed" && activity?.status === "published" && activity.startsAt && Date.now() < activity.startsAt.getTime()) || r.status === "waitlisted" ? (
          <Button variant="dangerOutline" size="sm" onClick={() => setTarget(r)}>
            {r.status === "waitlisted" ? t("remove") : t("cancel")}
            <span className="sr-only">{" "}{r.status === "waitlisted" ? t("removeName", { name: r.student.fullName }) : t("cancelName", { name: r.student.fullName })}</span>
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      {notice ? <Alert variant="success">{notice.map((part) => tm(part)).join(" ")}</Alert> : null}
      <SurfaceCard className="flex flex-col gap-4 p-5">
        <FormField label={t("activity")} hideRequirementBadge size="comfortable">
          <Select
            value={activityId ?? ""}
            onChange={(e) => {
              setChosenId(e.target.value);
              resetFilters();
              setNotice(null);
            }}
            options={activities.activities.map((a) => ({ value: a.id, label: `${a.title} (${a.id})` }))}
          />
        </FormField>
        {activity ? (
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              [t("confirmed"), activity.capacity === null ? t("unlimited", { count: String(activity.confirmedCount) }) : `${activity.confirmedCount} / ${activity.capacity}`],
              [t("waitingList"), activity.waitlistEnabled ? String(activity.waitlistedCount) : t("off")],
              [t("cancelled"), String(activity.cancelledCount)],
              [t("starts"), formatDateTime(activity.startsAt, locale)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-surface-muted/60 px-4 py-3">
                <dt className="text-text-muted">{label}</dt>
                <dd className="text-base font-semibold text-heading">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </SurfaceCard>

      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,2fr)_auto]"
        role="search"
        aria-label={t("filter")}
        onSubmit={(e) => {
          e.preventDefault();
          setAppliedSearch(search.trim());
        }}
      >
        <FormField label={t("status")} hideRequirementBadge size="comfortable">
          <Select value={status} placeholder={t("allStatuses")} options={STATUS_OPTIONS.map((o) => ({ ...o, label: tm(o.label) }))} onChange={(e) => setStatus(e.target.value as ManagerStatusFilter | "")} />
        </FormField>
        <FormField label={t("faculty")} hideRequirementBadge size="comfortable">
          <Select value={facultyId} placeholder={t("allFaculties")} options={facultyOptions} onChange={(e) => setFacultyId(e.target.value)} />
        </FormField>
        <FormField label={t("enrollmentYear")} hideRequirementBadge size="comfortable">
          <Select value={year} placeholder={t("allYears")} options={yearOptions} onChange={(e) => setYear(e.target.value)} />
        </FormField>
        <FormField label={t("search")} hideRequirementBadge size="comfortable">
          <TextInput type="search" value={search} placeholder={t("searchPlaceholder")} maxLength={100} onChange={(e) => setSearch(e.target.value)} />
        </FormField>
        <div className="flex items-end">
          <Button type="submit" variant="activity">
            {t("search")}
          </Button>
        </div>
      </form>

      {filtered.status === "forbidden" ? (
        <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />
      ) : (
        <DataTable
          caption={COPY.tableCaption}
          columns={columns}
          rows={filtered.list?.items ?? []}
          rowKey={(r) => r.id}
          loading={filtered.status === "loading"}
          error={
            filtered.status === "error" ? (
              <ErrorState title={COPY.errorTitle} description={COPY.errorDescription} retryLabel={content.retry} onRetry={filtered.reload} />
            ) : undefined
          }
          empty={<EmptyState title={COPY.emptyTitle} description={COPY.emptyDescription} />}
        />
      )}

      <CancelDialog
        target={target}
        service={service}
        onClose={() => setTarget(null)}
        onDone={(message) => {
          setTarget(null);
          setNotice(message);
          all.reload();
          filtered.reload();
        }}
      />
    </div>
  );
}
