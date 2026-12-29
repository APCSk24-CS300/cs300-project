"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { useMessage } from "@/i18n/useMessage";
import { msg } from "@/i18n/message";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import { fieldMessage } from "@/features/reference-data/components/shared";
import { useLocalName } from "@/features/reference-data/hooks/useLocalName";
import { referenceDataService } from "@/features/reference-data/services/reference-data.service";
import type { AcademicYear, ProgramCalendar, TermCalendar } from "@/features/reference-data/types/reference-data";

const ALL = "";

/**
 * Which calendar each program follows in one academic year, with an optional faculty (specs/011). A row with a faculty wins over
 * the "All faculties" row; programs with no "All faculties" row are listed so nobody is left without a term by accident.
 */
export function MappingsSection({ year, onNotice }: { year: AcademicYear; onNotice: (notice: string) => void }) {
  const t = useTranslations("referenceData.mappings");
  const tc = useTranslations("referenceData.common");
  const tm = useMessage();
  const localName = useLocalName();
  const overview = useAsyncResource(() => referenceDataService.listMappings(year.academicYearId), ["mappings", year.academicYearId]);
  const calendars = useAsyncResource(() => referenceDataService.listCalendars(year.academicYearId), ["mapping-calendars", year.academicYearId]);
  const faculties = useAsyncResource(() => adminUsersService.listFaculties(), ["mapping-faculties"]);
  const programs = useAsyncResource(() => referenceDataService.listPrograms(false), ["mapping-programs"]);
  const [editing, setEditing] = useState<{ mapping: ProgramCalendar | null } | null>(null);
  const [removing, setRemoving] = useState<ProgramCalendar | null>(null);
  const [form, setForm] = useState({ programId: "", facultyId: ALL, calendarId: "" });
  const reload = () => { overview.retry(); calendars.retry(); };
  const change = useChange(reload);
  const calendarName = (c: TermCalendar) => `${localName(c)} (${c.code})`;
  const facultyName = (id: string | null, fallback: string | null) => (id === null ? t("allFaculties") : faculties.data?.find((f) => f.id === id)?.name ?? fallback ?? id);

  function open(mapping: ProgramCalendar | null) {
    setForm({ programId: mapping?.programId ?? "", facultyId: mapping?.facultyId ?? ALL, calendarId: mapping?.calendarId ?? "" });
    change.clearError();
    setEditing({ mapping });
  }
  function close() { setEditing(null); reload(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const mapping = editing?.mapping ?? null;
    const saved = await change.run(() => (mapping
      ? referenceDataService.updateMapping(mapping, form.calendarId)
      : referenceDataService.createMapping({ programId: form.programId, academicYearId: year.academicYearId, facultyId: form.facultyId || null, calendarId: form.calendarId })));
    if (saved) { onNotice(msg("referenceData.common.saved", { name: saved.programCode })); close(); }
  }

  async function confirmRemove() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    const done = await change.run(() => referenceDataService.removeMapping(target));
    if (done) onNotice(msg("referenceData.common.deleted", { name: target.programCode }));
    reload();
  }

  const columns: Column<ProgramCalendar>[] = [
    { key: "program", header: t("program"), className: "whitespace-nowrap font-semibold text-heading", cell: (m) => m.programCode },
    { key: "faculty", header: t("faculty"), cell: (m) => (m.facultyId === null ? <span className="text-text-muted">{t("allFaculties")}</span> : facultyName(m.facultyId, m.facultyName)) },
    {
      key: "calendar", header: t("calendar"),
      cell: (m) => <span className="inline-flex flex-wrap items-center gap-2">{m.calendarCode}{m.calendarActive ? null : <Badge tone="warning">{t("draftCalendar")}</Badge>}</span>,
    },
    {
      key: "actions", header: tc("actions"), className: "text-right whitespace-nowrap",
      cell: (m) => (
        <div className="flex flex-nowrap justify-end gap-2">
          <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={`${t("edit")}: ${m.programCode}`} onClick={() => open(m)} />
          <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${tc("remove")}: ${m.programCode}`} onClick={() => setRemoving(m)} />
        </div>
      ),
    },
  ];

  const unmapped = overview.data?.unmappedPrograms ?? [];
  const mapping = editing?.mapping ?? null;
  return (
    <section aria-labelledby="mappings-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="mappings-heading" className="text-xl font-semibold text-heading">{t("title")} · {year.code}</h2>
        <Button size="sm" onClick={() => open(null)}>{t("add")}</Button>
      </div>
      <p className="text-sm text-text-muted">{t("description")}</p>
      <ChangeErrors change={change} />
      {overview.status === "success" ? (
        unmapped.length > 0
          ? <Alert variant="warning" title={t("title")}>{t("unmapped", { list: unmapped.map((p) => p.code).join(", ") })}</Alert>
          : <p className="text-sm text-success" role="status">{t("allMapped")}</p>
      ) : null}
      <DataTable
        caption={t("title")}
        columns={columns}
        rows={overview.data?.items ?? []}
        rowKey={(m) => m.programCalendarId}
        loading={overview.status === "loading"}
        error={overview.status === "error" ? <ErrorState className="min-h-0 border-0" title={tc("loadFailed")} description={tm(toUserMessage(overview.error, "load"))} onRetry={overview.retry} /> : undefined}
        empty={<EmptyState className="min-h-0 border-0" title={t("none")} description="" />}
      />

      <Dialog open={editing !== null} title={mapping ? t("edit") : t("add")} onClose={close}>
        <form onSubmit={submit} noValidate aria-label={mapping ? t("edit") : t("add")} className="flex flex-col gap-4">
          <ChangeErrors change={change} />
          <FormField label={t("program")} size="comfortable" required error={fieldMessage(change.error, "programId")}>
            <Select
              value={form.programId} disabled={mapping !== null} placeholder="—" onChange={(e) => setForm({ ...form, programId: e.target.value })}
              options={(programs.data ?? []).map((p) => ({ value: p.programId, label: `${p.code} · ${localName(p)}` }))}
            />
          </FormField>
          <FormField label={t("faculty")} size="comfortable" error={fieldMessage(change.error, "facultyId")}>
            <Select
              value={form.facultyId} disabled={mapping !== null} onChange={(e) => setForm({ ...form, facultyId: e.target.value })}
              placeholder={t("allFaculties")} options={(faculties.data ?? []).map((f) => ({ value: f.id, label: f.name }))}
            />
          </FormField>
          <FormField label={t("calendar")} size="comfortable" required error={fieldMessage(change.error, "calendarId")}>
            <Select
              value={form.calendarId} placeholder="—" onChange={(e) => setForm({ ...form, calendarId: e.target.value })}
              options={(calendars.data ?? []).map((c) => ({ value: c.calendarId, label: c.isActive ? calendarName(c) : `${calendarName(c)} — ${t("draftCalendar")}` }))}
            />
          </FormField>
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="ghost" onClick={close}>{tc("cancel")}</Button>
            <Button type="submit" isLoading={change.pending} disabled={!form.calendarId || (mapping === null && !form.programId)}>{tc("save")}</Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog open={removing !== null} title={t("removeQuestion")} confirmLabel={tc("remove")} confirmVariant="danger" onConfirm={confirmRemove} onCancel={() => setRemoving(null)}>
        {removing ? t("removeBody", { program: removing.programCode }) : null}
      </ConfirmDialog>
    </section>
  );
}
