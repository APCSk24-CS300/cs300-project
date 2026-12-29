"use client";

import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/libs/cn";
import { addDays, dayNumber, formatDay } from "@/features/reference-data/lib/dates";
import { useLocalName } from "@/features/reference-data/hooks/useLocalName";
import type { AcademicYear, Term, TermCalendar } from "@/features/reference-data/types/reference-data";

interface Bar {
  term: Term;
  left: number;
  width: number;
  /** The end date is unknown: the bar runs to the end of the axis. */
  open: boolean;
}

/**
 * One calendar as a timeline (specs/011): regular terms as bars on one lane, the summer term on its own lane so its overlap
 * with HK3 stays visible, gaps between regular terms (Tết, breaks) highlighted, and an end date that is not confirmed drawn
 * dashed. The axis runs over the academic year, widened to any term that reaches outside it.
 */
export function CalendarTimeline({ calendar, year }: { calendar: TermCalendar; year: AcademicYear }) {
  const t = useTranslations("referenceData.calendars");
  const locale = useLocale();
  const localName = useLocalName();

  const starts = [year.startDate, ...calendar.terms.map((term) => term.startDate)];
  const ends = [year.endDate, ...calendar.terms.map((term) => term.endDate ?? term.startDate)];
  const first = starts.reduce((a, b) => (a < b ? a : b));
  const last = ends.reduce((a, b) => (a > b ? a : b));
  const origin = dayNumber(first);
  const span = dayNumber(last) - origin + 1;
  const place = (start: string, end: string) => ({ left: ((dayNumber(start) - origin) / span) * 100, width: ((dayNumber(end) - dayNumber(start) + 1) / span) * 100 });

  const bars = (type: Term["type"]): Bar[] =>
    calendar.terms.filter((term) => term.type === type).sort((a, b) => a.startDate.localeCompare(b.startDate)).map((term) => ({
      term, open: term.endDate === null, ...place(term.startDate, term.endDate ?? last),
    }));
  const regular = bars("regular");
  const summer = bars("summer");
  const gaps = regular.flatMap((bar, i) => {
    const previous = regular[i - 1]?.term;
    if (!previous?.endDate || addDays(previous.endDate, 1) >= bar.term.startDate) return [];
    const from = addDays(previous.endDate, 1), to = addDays(bar.term.startDate, -1);
    return [{ from, to, ...place(from, to) }];
  });

  const barLabel = (bar: Bar) => `${bar.term.code} · ${formatDay(bar.term.startDate, locale)} – ${bar.open ? "?" : formatDay(bar.term.endDate, locale)}`;
  const lane = (kind: "regular" | "summer", items: Bar[]) => (
    <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2" data-lane={kind}>
      <span className="text-xs font-medium text-text-muted">{t(`lane.${kind}`)}</span>
      <ol className="relative h-9 rounded-lg bg-surface-muted" aria-label={t(kind === "regular" ? "legendRegular" : "legendSummer")}>
        {kind === "regular" ? gaps.map((gap) => (
          <li
            key={gap.from}
            data-gap={`${gap.from}/${gap.to}`}
            title={t("warning.TERM_GAP", { from: formatDay(gap.from, locale), to: formatDay(gap.to, locale) })}
            className="absolute inset-y-0 border-x border-warning bg-warning/15"
            style={{ left: `${gap.left}%`, width: `${gap.width}%` }}
          >
            <span className="sr-only">{t("legendGap")}</span>
          </li>
        )) : null}
        {items.map((bar) => (
          <li
            key={bar.term.termId}
            data-term={bar.term.code}
            data-confirmed={bar.term.endDateConfirmed && !bar.open ? "true" : "false"}
            title={`${localName(bar.term)} · ${barLabel(bar)}`}
            className={cn(
              "absolute inset-y-1 flex items-center overflow-hidden whitespace-nowrap rounded-md border-2 px-2 text-xs font-semibold",
              kind === "regular" ? "border-primary bg-primary text-on-primary" : "border-info bg-info-surface text-info",
              bar.term.endDateConfirmed && !bar.open ? "border-solid" : "border-dashed",
              bar.open && "rounded-r-none",
            )}
            style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
          >
            <span className="truncate">{barLabel(bar)}</span>
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <div role="group" aria-label={t("timeline", { name: localName(calendar) })} className="flex flex-col gap-2">
      {lane("regular", regular)}
      {summer.length > 0 ? lane("summer", summer) : null}
      <div className="grid grid-cols-[4.5rem_1fr] gap-2 text-xs text-text-muted">
        <span aria-hidden="true" />
        <div className="flex justify-between">
          <span>{formatDay(first, locale)}</span>
          <span>{formatDay(last, locale)}</span>
        </div>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
        <li className="flex items-center gap-1"><span className="inline-block h-3 w-5 rounded-sm border-2 border-primary bg-primary" aria-hidden="true" />{t("legendRegular")}</li>
        <li className="flex items-center gap-1"><span className="inline-block h-3 w-5 rounded-sm border-2 border-info bg-info-surface" aria-hidden="true" />{t("legendSummer")}</li>
        <li className="flex items-center gap-1"><span className="inline-block h-3 w-5 rounded-sm border border-warning bg-warning/15" aria-hidden="true" />{t("legendGap")}</li>
        <li className="flex items-center gap-1"><span className="inline-block h-3 w-5 rounded-sm border-2 border-dashed border-primary" aria-hidden="true" />{t("legendUnconfirmed")}</li>
      </ul>
    </div>
  );
}
