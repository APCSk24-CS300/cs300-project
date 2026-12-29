"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CopyIcon, PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { useMessage } from "@/i18n/useMessage";
import { msg } from "@/i18n/message";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { CalendarTimeline } from "@/features/reference-data/components/CalendarTimeline";
import { CalendarDialog, TermDialog, blankTerm, termToForm } from "@/features/reference-data/components/CalendarForms";
import { removeNotice } from "@/features/reference-data/components/shared";
import { useLocalName } from "@/features/reference-data/hooks/useLocalName";
import { formatDay } from "@/features/reference-data/lib/dates";
import { referenceDataService } from "@/features/reference-data/services/reference-data.service";
import type { AcademicYear, CalendarForm, CalendarWarning, Term, TermCalendar } from "@/features/reference-data/types/reference-data";

type Dialog =
  | { kind: "calendar"; mode: "create" | "copy" | "edit"; calendar?: TermCalendar; initial: CalendarForm }
  | { kind: "term"; calendar: TermCalendar; term: Term | null; mode: "edit" | "confirm" };
type Removing = { kind: "calendar"; calendar: TermCalendar } | { kind: "term"; calendar: TermCalendar; term: Term };

/** The calendars of one academic year (specs/011): timeline, warnings, terms, copy to the next year. */
export function CalendarsSection({ year, onNotice }: { year: AcademicYear; onNotice: (notice: string) => void }) {
  const t = useTranslations("referenceData");
  const tm = useMessage();
  const locale = useLocale();
  const localName = useLocalName();
  const list = useAsyncResource<TermCalendar[]>(() => referenceDataService.listCalendars(year.academicYearId), ["calendars", year.academicYearId]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [removing, setRemoving] = useState<Removing | null>(null);
  const change = useChange(() => list.retry());

  const close = () => { setDialog(null); list.retry(); };
  const saved = (name: string) => { onNotice(msg("referenceData.common.saved", { name })); close(); };

  const blank = (): CalendarForm => ({ academicYearId: year.academicYearId, code: "", nameVi: "", nameEn: "", sourceNote: "", isActive: true, terms: [blankTerm([], year)] });
  const formOf = (c: TermCalendar): CalendarForm => ({
    academicYearId: c.academicYearId, code: c.code, nameVi: c.nameVi, nameEn: c.nameEn, sourceNote: c.sourceNote ?? "", isActive: c.isActive, terms: c.terms.map(termToForm),
  });

  async function copyToNextYear(calendar: TermCalendar) {
    const draft = await change.run(() => referenceDataService.nextYearDraft(calendar.calendarId));
    if (draft) setDialog({ kind: "calendar", mode: "copy", initial: draft });
  }

  async function confirmRemove() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    if (target.kind === "calendar") {
      const notice = await removeNotice(change, localName(target.calendar), () => referenceDataService.removeCalendar(target.calendar.calendarId, target.calendar.version));
      if (notice) onNotice(notice);
    } else {
      const done = await change.run(() => referenceDataService.deleteTerm(target.term));
      if (done) onNotice(msg("referenceData.common.deleted", { name: target.term.code }));
    }
    list.retry();
  }

  const warningText = (w: CalendarWarning) => t(`calendars.warning.${w.code}`, { from: formatDay(w.from, locale), to: formatDay(w.to, locale), term: w.termCode ?? "" });

  const termColumns = (calendar: TermCalendar): Column<Term>[] => [
    { key: "code", header: t("calendars.term.code"), className: "whitespace-nowrap font-semibold text-heading", cell: (x) => (x.aliases.length ? `${x.code} (${x.aliases.join(", ")})` : x.code) },
    { key: "name", header: t("common.nameVi"), cell: (x) => localName(x) },
    { key: "type", header: t("calendars.term.type"), className: "whitespace-nowrap", cell: (x) => t(`calendars.term.${x.type}`) },
    { key: "start", header: t("calendars.term.start"), className: "whitespace-nowrap", cell: (x) => formatDay(x.startDate, locale) },
    {
      key: "end", header: t("calendars.term.end"), className: "whitespace-nowrap",
      cell: (x) => (x.endDate ? <span>{formatDay(x.endDate, locale)}{x.endDateConfirmed ? "" : " *"}</span> : <span className="text-warning">{t("calendars.term.endUnknown")}</span>),
    },
    {
      key: "actions", header: t("common.actions"), className: "text-right whitespace-nowrap",
      cell: (x) => (
        <div className="flex flex-nowrap justify-end gap-2">
          <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={`${t("common.edit")} ${x.code}`} onClick={() => setDialog({ kind: "term", calendar, term: x, mode: "edit" })} />
          <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${t("common.remove")} ${x.code}`} onClick={() => setRemoving({ kind: "term", calendar, term: x })} />
        </div>
      ),
    },
  ];

  return (
    <section aria-labelledby="calendars-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="calendars-heading" className="text-xl font-semibold text-heading">{t("calendars.title")} · {year.code}</h2>
        <Button size="sm" onClick={() => setDialog({ kind: "calendar", mode: "create", initial: blank() })}>{t("calendars.add")}</Button>
      </div>
      <ChangeErrors change={change} />
      {list.status === "error" ? <ErrorState className="min-h-0" title={t("common.loadFailed")} description={tm(toUserMessage(list.error, "load"))} onRetry={list.retry} /> : null}
      {list.status === "loading" && !list.data ? <p role="status" className="text-sm text-text-muted">…</p> : null}
      {list.status === "success" && (list.data ?? []).length === 0 ? <EmptyState className="min-h-0" title={t("calendars.none")} description={t("calendars.tentative")} /> : null}
      {(list.data ?? []).map((calendar) => (
        <SurfaceCard key={calendar.calendarId} className="flex flex-col gap-4 p-5" aria-label={localName(calendar)}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-heading">
                {localName(calendar)}
                <span className="text-sm font-normal text-text-muted">{calendar.code}</span>
                {calendar.isActive ? <StatusBadge status="active" /> : <Badge tone="warning" withDot>{t("calendars.draft")}</Badge>}
              </h3>
              {calendar.sourceNote ? <p className="mt-1 text-sm text-text-muted">{t("calendars.source", { note: calendar.sourceNote })}</p> : null}
              {!calendar.isActive ? <p className="text-xs text-text-muted">{t("calendars.draftHint")}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={`${t("common.edit")} ${calendar.code}`} onClick={() => setDialog({ kind: "calendar", mode: "edit", calendar, initial: formOf(calendar) })} />
              <IconButton size="sm" variant="outline" icon={CopyIcon} label={`${t("calendars.copyNext")}: ${calendar.code}`} onClick={() => copyToNextYear(calendar)} isLoading={change.pending} />
              <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${t("common.remove")} ${calendar.code}`} onClick={() => setRemoving({ kind: "calendar", calendar })} />
            </div>
          </div>
          {calendar.terms.length > 0 ? <CalendarTimeline calendar={calendar} year={year} /> : null}
          {calendar.warnings.length > 0 ? (
            <Alert variant="warning" title={t("calendars.title")}>
              <ul className="flex flex-col gap-2">
                {calendar.warnings.map((w, i) => {
                  const term = calendar.terms.find((x) => x.code === w.termCode);
                  return (
                    <li key={`${w.code}-${w.termCode}-${i}`} className="flex flex-wrap items-center justify-between gap-2">
                      <span>{warningText(w)}</span>
                      {term && (w.code === "END_DATE_UNCONFIRMED" || w.code === "END_DATE_MISSING") ? (
                        <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "term", calendar, term, mode: "confirm" })}>{t("calendars.confirmEnd")}</Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Alert>
          ) : null}
          <DataTable
            caption={`${t("calendars.terms")} · ${calendar.code}`}
            columns={termColumns(calendar)}
            rows={[...calendar.terms].sort((a, b) => a.order - b.order)}
            rowKey={(x) => x.termId}
            empty={<EmptyState className="min-h-0 border-0" title={t("calendars.noTerms")} description="" />}
          />
          <div>
            <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "term", calendar, term: null, mode: "edit" })}>{t("calendars.addTerm")}</Button>
          </div>
        </SurfaceCard>
      ))}

      {dialog?.kind === "calendar" ? (
        <CalendarDialog mode={dialog.mode} calendar={dialog.calendar} initial={dialog.initial} year={year} onClose={close} onSaved={saved} />
      ) : null}
      {dialog?.kind === "term" ? (
        <TermDialog calendar={dialog.calendar} term={dialog.term} mode={dialog.mode} year={year} onClose={close} onSaved={() => { onNotice(msg("referenceData.common.saved", { name: dialog.calendar.code })); close(); }} />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        title={removing ? t("common.removeQuestion", { name: removing.kind === "calendar" ? localName(removing.calendar) : removing.term.code }) : ""}
        confirmLabel={t("common.removeAction")}
        confirmVariant="danger"
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      >
        {removing?.kind === "term" ? t("calendars.removeTerm", { term: removing.term.code }) : t("common.removeBody")}
      </ConfirmDialog>
    </section>
  );
}
