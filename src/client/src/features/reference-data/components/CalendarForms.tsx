"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { TrashIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { IconButton } from "@/components/ui/IconButton";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { CheckboxField, NameFields, fieldMessage } from "@/features/reference-data/components/shared";
import { referenceDataService } from "@/features/reference-data/services/reference-data.service";
import { formatDay } from "@/features/reference-data/lib/dates";
import type { AcademicYear, CalendarForm, Term, TermCalendar, TermCode, TermForm } from "@/features/reference-data/types/reference-data";

const CODES: TermCode[] = ["HK1", "HK2", "HK3", "HE"];

/** A new term for the next free code and order, with its default names. */
export function blankTerm(existing: { code: TermCode; order: number }[], year: AcademicYear | null): TermForm {
  const used = new Set(existing.map((t) => t.code));
  const code = CODES.find((c) => !used.has(c)) ?? "HK1";
  const type = code === "HE" ? "summer" : "regular";
  return {
    code, order: Math.max(0, ...existing.map((t) => t.order)) + 1, type,
    nameVi: code === "HE" ? "Học kỳ hè" : `Học kỳ ${code.slice(2)}`, nameEn: code === "HE" ? "Summer term" : `Semester ${code.slice(2)}`,
    aliases: [], startDate: year?.startDate ?? "", endDate: null, endDateConfirmed: true, conductEvaluated: type === "regular",
  };
}

export const termToForm = (t: Term): TermForm => ({
  code: t.code, order: t.order, type: t.type, nameVi: t.nameVi, nameEn: t.nameEn, aliases: t.aliases, startDate: t.startDate, endDate: t.endDate,
  endDateConfirmed: t.endDateConfirmed, conductEvaluated: t.conductEvaluated,
});

/** The inputs of one term; `error` maps a field name to the server's message for it. */
export function TermFields({ value, onChange, error }: { value: TermForm; onChange: (next: TermForm) => void; error: (field: string) => string | undefined }) {
  const t = useTranslations("referenceData.calendars.term");
  const set = (patch: Partial<TermForm>) => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label={t("code")} size="comfortable" required error={error("code")}>
          <Select
            value={value.code}
            onChange={(e) => {
              const code = e.target.value as TermCode;
              set({ code, type: code === "HE" ? "summer" : "regular", conductEvaluated: code !== "HE" && value.conductEvaluated });
            }}
            options={CODES.map((c) => ({ value: c, label: c }))}
          />
        </FormField>
        <FormField label={t("order")} size="comfortable" required error={error("order")}>
          <TextInput type="number" min={1} max={9} value={value.order} onChange={(e) => set({ order: Number(e.target.value) })} />
        </FormField>
        <FormField label={t("type")} size="comfortable" error={error("type")}>
          <Select value={value.type} disabled onChange={() => undefined} options={[{ value: "regular", label: t("regular") }, { value: "summer", label: t("summer") }]} />
        </FormField>
      </div>
      <NameFields vi={value.nameVi} en={value.nameEn} onVi={(nameVi) => set({ nameVi })} onEn={(nameEn) => set({ nameEn })} error={(f) => error(f)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t("start")} size="comfortable" required error={error("startDate")}>
          <TextInput type="date" value={value.startDate} onChange={(e) => set({ startDate: e.target.value })} />
        </FormField>
        <FormField label={t("end")} size="comfortable" error={error("endDate")}>
          <TextInput type="date" value={value.endDate ?? ""} onChange={(e) => set({ endDate: e.target.value || null, endDateConfirmed: e.target.value ? value.endDateConfirmed : false })} />
        </FormField>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <CheckboxField label={t("endConfirmed")} checked={value.endDate !== null && value.endDateConfirmed} onChange={(endDateConfirmed) => set({ endDateConfirmed })} />
        {value.type === "regular" ? <CheckboxField label={t("conduct")} checked={value.conductEvaluated} onChange={(conductEvaluated) => set({ conductEvaluated })} /> : null}
      </div>
      <FormField label={t("aliases")} size="comfortable" error={error("aliases")}>
        <TextInput value={value.aliases.join(", ")} onChange={(e) => set({ aliases: e.target.value.split(",").map((a) => a.trim()).filter(Boolean) })} />
      </FormField>
    </div>
  );
}

/** Add or edit one term of a calendar, or just confirm its end date. */
export function TermDialog({ calendar, term, mode, year, onClose, onSaved }: {
  calendar: TermCalendar; term: Term | null; mode: "edit" | "confirm"; year: AcademicYear; onClose: () => void; onSaved: (notice: string) => void;
}) {
  const t = useTranslations("referenceData");
  const locale = useLocale();
  const [form, setForm] = useState<TermForm>(() => (term ? termToForm(term) : blankTerm(calendar.terms, year)));
  const change = useChange(onClose);
  const error = (field: string) => fieldMessage(change.error, field);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await change.run(() => {
      if (!term) return referenceDataService.addTerm(calendar.calendarId, form);
      if (mode === "confirm") return referenceDataService.updateTerm(term, { endDate: form.endDate, endDateConfirmed: true });
      return referenceDataService.updateTerm(term, {
        code: form.code, order: form.order, type: form.type, nameVi: form.nameVi, nameEn: form.nameEn, aliases: form.aliases, startDate: form.startDate,
        endDate: form.endDate, endDateConfirmed: form.endDate ? form.endDateConfirmed : false, conductEvaluated: form.type === "regular" && form.conductEvaluated,
      });
    });
    if (saved) onSaved(`${form.code}`);
  }

  const title = mode === "confirm" && term ? t("calendars.confirmEndFor", { term: term.code }) : term ? t("calendars.editTerm") : t("calendars.addTerm");
  return (
    <Dialog open title={title} description={mode === "confirm" ? t("calendars.confirmEndHint") : undefined} onClose={onClose}>
      <form onSubmit={submit} noValidate aria-label={title} className="flex flex-col gap-4">
        <ChangeErrors change={change} />
        {mode === "confirm" ? (
          <FormField label={t("calendars.term.end")} size="comfortable" required error={error("endDate")}>
            <TextInput type="date" value={form.endDate ?? ""} onChange={(e) => setForm({ ...form, endDate: e.target.value || null })} />
          </FormField>
        ) : (
          <TermFields value={form} onChange={setForm} error={error} />
        )}
        {term ? <p className="text-xs text-text-muted">{formatDay(term.startDate, locale)} – {formatDay(term.endDate, locale)}</p> : null}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" isLoading={change.pending} disabled={mode === "confirm" && !form.endDate}>{mode === "confirm" ? t("calendars.confirmEnd") : t("common.save")}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Create a calendar with its terms (also "copy to next year": the form opens filled with the draft the server built, with every
 * end date unconfirmed), or edit the calendar's own fields.
 */
export function CalendarDialog({ mode, calendar, initial, year, onClose, onSaved }: {
  mode: "create" | "copy" | "edit"; calendar?: TermCalendar; initial: CalendarForm; year: AcademicYear; onClose: () => void; onSaved: (name: string) => void;
}) {
  const t = useTranslations("referenceData");
  const [form, setForm] = useState<CalendarForm>(initial);
  const change = useChange(onClose);
  const error = (field: string) => fieldMessage(change.error, field);
  const editing = mode === "edit";
  const title = editing ? t("calendars.edit") : mode === "copy" ? t("calendars.copyTitle", { name: form.code }) : t("calendars.add");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await change.run(() => (editing && calendar
      ? referenceDataService.updateCalendar(calendar.calendarId, form, calendar.version)
      : referenceDataService.createCalendar(form)));
    if (saved) onSaved(saved.code);
  }

  const setTerm = (i: number, next: TermForm) => setForm({ ...form, terms: form.terms.map((x, j) => (j === i ? next : x)) });
  return (
    <Dialog open title={title} description={mode === "copy" ? t("calendars.copyHint") : undefined} onClose={onClose} className="max-w-3xl">
      <form onSubmit={submit} noValidate aria-label={title} className="flex flex-col gap-4">
        <ChangeErrors change={change} />
        <FormField label={t("common.code")} size="comfortable" required error={error("code")}>
          <TextInput value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
        </FormField>
        <NameFields vi={form.nameVi} en={form.nameEn} onVi={(nameVi) => setForm({ ...form, nameVi })} onEn={(nameEn) => setForm({ ...form, nameEn })} error={error} />
        <FormField label={t("calendars.sourceNote")} size="comfortable" error={error("sourceNote")}>
          <TextInput value={form.sourceNote} onChange={(e) => setForm({ ...form, sourceNote: e.target.value })} />
        </FormField>
        <CheckboxField label={t("calendars.isActive")} checked={form.isActive} onChange={(isActive) => setForm({ ...form, isActive })} />
        {error("terms") ? <p role="alert" className="text-sm text-danger">{error("terms")}</p> : null}
        {editing ? null : (
          <fieldset className="flex flex-col gap-4">
            <legend className="text-sm font-semibold text-heading">{t("calendars.terms")}</legend>
            {form.terms.map((term, i) => (
              <div key={i} className="flex flex-col gap-3 rounded-xl border border-divider p-4" role="group" aria-label={`${t("calendars.term.code")} ${term.code}`}>
                <TermFields value={term} onChange={(next) => setTerm(i, next)} error={(f) => error(`terms[${i}].${f}`)} />
                <div>
                  <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${t("common.remove")} ${term.code}`} onClick={() => setForm({ ...form, terms: form.terms.filter((_, j) => j !== i) })} />
                </div>
              </div>
            ))}
            {form.terms.length < 4 ? (
              <div>
                <Button size="sm" variant="outline" onClick={() => setForm({ ...form, terms: [...form.terms, blankTerm(form.terms, year)] })}>{t("calendars.addTerm")}</Button>
              </div>
            ) : null}
          </fieldset>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" isLoading={change.pending}>{t("common.save")}</Button>
        </div>
      </form>
    </Dialog>
  );
}
