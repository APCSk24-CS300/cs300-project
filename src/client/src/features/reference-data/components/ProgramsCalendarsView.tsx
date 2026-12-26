"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { useMessage } from "@/i18n/useMessage";
import { msg } from "@/i18n/message";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { CalendarsSection } from "@/features/reference-data/components/CalendarsSection";
import { MappingsSection } from "@/features/reference-data/components/MappingsSection";
import { ProgramsSection } from "@/features/reference-data/components/ProgramsSection";
import { fieldMessage, removeNotice } from "@/features/reference-data/components/shared";
import { formatDay } from "@/features/reference-data/lib/dates";
import { referenceDataService } from "@/features/reference-data/services/reference-data.service";
import type { AcademicYear, YearForm } from "@/features/reference-data/types/reference-data";

const todayVn = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
/** The year to show first: the one containing today, else the newest. */
const defaultYear = (years: AcademicYear[]): AcademicYear | undefined =>
  years.find((y) => y.startDate <= todayVn() && todayVn() <= y.endDate) ?? years[0];

function YearDialog({ year, onClose, onSaved }: { year: AcademicYear | null; onClose: () => void; onSaved: (saved: AcademicYear) => void }) {
  const t = useTranslations("referenceData");
  const [form, setForm] = useState<YearForm>({ code: year?.code ?? "", startDate: year?.startDate ?? "", endDate: year?.endDate ?? "" });
  const change = useChange(onClose);
  const error = (field: string) => fieldMessage(change.error, field);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await change.run(() => (year ? referenceDataService.updateYear(year.academicYearId, form, year.version) : referenceDataService.createYear(form)));
    if (saved) onSaved(saved);
  }
  const title = year ? t("years.edit") : t("years.add");
  return (
    <Dialog open title={title} description={t("years.overlapNote")} onClose={onClose}>
      <form onSubmit={submit} noValidate aria-label={title} className="flex flex-col gap-4">
        <ChangeErrors change={change} />
        <FormField label={t("years.code")} size="comfortable" required error={error("code")}>
          <TextInput value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("years.start")} size="comfortable" required error={error("startDate")}>
            <TextInput type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </FormField>
          <FormField label={t("years.end")} size="comfortable" required error={error("endDate")}>
            <TextInput type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </FormField>
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" isLoading={change.pending}>{t("common.save")}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Programs & academic calendars (specs/011): pick an academic year, then its calendars (timeline, warnings, copy to the next
 * year), which calendar each program follows, and the programs themselves.
 */
export function ProgramsCalendarsView() {
  const t = useTranslations("referenceData");
  const tm = useMessage();
  const years = useAsyncResource(() => referenceDataService.listYears(), ["academic-years"]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [yearDialog, setYearDialog] = useState<{ year: AcademicYear | null } | null>(null);
  const [removing, setRemoving] = useState<AcademicYear | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const change = useChange(() => years.retry());

  if (years.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;
  const list = years.data ?? [];
  const year = list.find((y) => y.academicYearId === chosen) ?? defaultYear(list);

  async function confirmRemove() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    const done = await removeNotice(change, target.code, () => referenceDataService.removeYear(target.academicYearId, target.version));
    if (done) { setNotice(done); setChosen(null); }
    years.retry();
  }

  return (
    <div className="flex flex-col gap-8">
      {notice ? <p role="status" className="text-sm font-medium text-success">{tm(notice)}</p> : null}
      <section aria-labelledby="year-heading" className="flex flex-col gap-3">
        <h2 id="year-heading" className="text-xl font-semibold text-heading">{t("years.title")}</h2>
        <ChangeErrors change={change} />
        {years.status === "error" ? <ErrorState className="min-h-0" title={t("common.loadFailed")} description={tm(toUserMessage(years.error, "load"))} onRetry={years.retry} /> : null}
        <div className="flex flex-wrap items-end gap-3">
          {list.length > 0 ? (
            <FormField label={t("years.select")} size="comfortable">
              <Select value={year?.academicYearId ?? ""} onChange={(e) => setChosen(e.target.value)} options={list.map((y) => ({ value: y.academicYearId, label: y.code }))} />
            </FormField>
          ) : null}
          <Button size="sm" onClick={() => setYearDialog({ year: null })}>{t("years.add")}</Button>
          {year ? <IconButton size="md" variant="outline" icon={PencilSimpleIcon} label={`${t("common.edit")} ${year.code}`} onClick={() => setYearDialog({ year })} /> : null}
          {year ? <IconButton size="md" variant="dangerOutline" icon={TrashIcon} label={`${t("common.remove")} ${year.code}`} onClick={() => setRemoving(year)} /> : null}
        </div>
        {year ? <p className="text-sm text-text-muted">{formatDay(year.startDate, "vi")} – {formatDay(year.endDate, "vi")}</p> : null}
      </section>

      {year ? (
        <>
          <CalendarsSection key={`c-${year.academicYearId}`} year={year} onNotice={setNotice} />
          <MappingsSection key={`m-${year.academicYearId}`} year={year} onNotice={setNotice} />
        </>
      ) : years.status === "success" ? <EmptyState className="min-h-0" title={t("years.none")} description="" /> : null}
      <ProgramsSection onNotice={setNotice} />

      {yearDialog ? (
        <YearDialog
          year={yearDialog.year}
          onClose={() => { setYearDialog(null); years.retry(); }}
          onSaved={(saved) => { setNotice(msg("referenceData.common.saved", { name: saved.code })); setChosen(saved.academicYearId); setYearDialog(null); years.retry(); }}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        title={removing ? t("common.removeQuestion", { name: removing.code }) : ""}
        confirmLabel={t("common.remove")}
        confirmVariant="danger"
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      >
        {t("common.removeBody")}
      </ConfirmDialog>
    </div>
  );
}
