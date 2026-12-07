"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { INTL_TAG, parseLocale } from "@/i18n/config";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { useCalendarUrlState, useMediaQuery, type CalendarView } from "../hooks";
import { addDays, addMonths, dayKeyOf, monthStart, parseDayKey, sameMonth, visibleRange, weekDays } from "../lib/dates";
import { countByStatus, groupEventsByDay, isSpan, upNext, type CalendarEvent } from "../lib/events";
import { monthTitle } from "../lib/format";
import { loadCalendarEvents, type LoadedCalendar } from "../lib/load-events";
import { AgendaList, DayAgenda } from "./DayAgenda";
import { CalendarFilters } from "./CalendarFilters";
import { CalendarToolbar } from "./CalendarToolbar";
import { DayEventsDialog, EventDetailsDialog } from "./EventDetails";
import { IcsExportButton } from "./IcsExportButton";
import { MonthGrid } from "./MonthGrid";
import { UpNextList } from "./UpNextList";
import { WeekStrip } from "./WeekStrip";

type Dialog = { kind: "event"; id: string } | { kind: "day"; key: string } | null;

function CalendarSkeleton() {
  const t = useTranslations("calendar");
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">{t("loading")}</span>
      <Skeleton className="hidden h-[520px] w-full rounded-card sm:block" />
      <div className="flex flex-col gap-3 sm:hidden">
        <Skeleton className="h-24 w-full rounded-card" />
        <Skeleton className="h-28 w-full rounded-card" />
        <Skeleton className="h-28 w-full rounded-card" />
      </div>
      <div className="hidden flex-wrap gap-3 sm:flex">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28 flex-[1_1_280px] rounded-card" />
        ))}
      </div>
    </div>
  );
}

/** My Calendar (UC-15): the student's registered, followed and open activities by date. */
export function CalendarPage({ load = loadCalendarEvents }: { load?: () => Promise<LoadedCalendar> }) {
  const t = useTranslations("calendar");
  const tag = INTL_TAG[parseLocale(useLocale())];
  const resource = useAsyncResource(() => load(), []);
  const url = useCalendarUrlState();
  const [dialog, setDialog] = useState<Dialog>(null);

  // 640px and up: a grid. 1024px and up: full chips. Below 640px: the week strip and a day list.
  const wide = useMediaQuery("(min-width: 640px)", true);
  const large = useMediaQuery("(min-width: 1024px)", true);

  const [openedAt] = useState(() => new Date());
  const now = resource.data?.now ?? openedAt;
  const today = dayKeyOf(now);
  const selected = url.date ?? today;
  const view: CalendarView = url.view === "agenda" ? "agenda" : wide ? "month" : "week";
  const views: CalendarView[] = wide ? ["month", "agenda"] : ["week", "agenda"];

  const all = useMemo(() => resource.data?.events ?? [], [resource.data]);
  const shown = useMemo(() => all.filter((event) => url.show.has(event.status)), [all, url.show]);
  const eventsByDay = useMemo(() => groupEventsByDay(shown), [shown]);
  // On wide screens a continuous multi-day event is one bar across the month, not a chip in every day.
  const spans = useMemo(() => (large ? shown.filter(isSpan) : []), [large, shown]);
  const chipsByDay = useMemo(() => (large ? groupEventsByDay(shown.filter((event) => !isSpan(event))) : eventsByDay), [large, shown, eventsByDay]);

  const { year, month } = parseDayKey(selected);
  const range = visibleRange(year, month);
  const inView = useMemo(() => {
    const [from, to] = view === "month" ? [range.from, range.to] : [monthStart(selected), addDays(monthStart(addMonths(selected, 1)), -1)];
    return all.filter((event) => {
      const key = dayKeyOf(event.start);
      return key >= from && key <= to;
    });
  }, [all, view, range.from, range.to, selected]);
  const counts = countByStatus(inView);

  const agendaDays = useMemo(
    () => [...eventsByDay.entries()].filter(([key]) => sameMonth(key, selected)).sort(([a], [b]) => a.localeCompare(b)),
    [eventsByDay, selected],
  );

  function open(event: CalendarEvent) {
    setDialog({ kind: "event", id: event.id });
  }
  function activateDay(key: string) {
    url.update({ date: key });
    if (large && (eventsByDay.get(key)?.length ?? 0) > 0) setDialog({ kind: "day", key });
  }
  function move(direction: -1 | 1) {
    if (view === "week") url.update({ date: addDays(selected, direction * 7) });
    else url.update({ date: addMonths(selected, direction) });
  }

  const dialogEvent = dialog?.kind === "event" ? (all.find((event) => event.id === dialog.id) ?? null) : null;
  const dayKey = dialog?.kind === "day" ? dialog.key : null;

  let body;
  if (resource.status === "loading") {
    body = <CalendarSkeleton />;
  } else if (resource.status !== "success") {
    body = (
      <div role="alert">
        <ErrorState title={t("error.title")} description={t("error.description")} retryLabel={t("error.retry")} onRetry={resource.retry} className="min-h-60" />
      </div>
    );
  } else {
    body = (
      <>
        <CalendarFilters show={url.show} counts={counts} onChange={(show) => url.update({ show })} />
        {view === "month" ? (
          <>
            <MonthGrid
              monthOf={selected}
              selected={selected}
              today={today}
              eventsByDay={chipsByDay}
              spans={spans}
              compact={!large}
              limit={large ? 2 : 3}
              tag={tag}
              onSelect={(key) => url.update({ date: key })}
              onActivate={activateDay}
              onOpenEvent={open}
            />
            {!large ? <DayAgenda dayKey={selected} events={eventsByDay.get(selected) ?? []} onOpen={open} /> : null}
          </>
        ) : view === "week" ? (
          <>
            <WeekStrip
              days={weekDays(selected)}
              selected={selected}
              today={today}
              eventsByDay={eventsByDay}
              tag={tag}
              onSelect={(key) => url.update({ date: key })}
              onSwipe={move}
            />
            <DayAgenda dayKey={selected} events={eventsByDay.get(selected) ?? []} onOpen={open} />
          </>
        ) : (
          <AgendaList days={agendaDays} onOpen={open} />
        )}
        {wide ? <UpNextList events={upNext(all, now)} now={now} onOpen={open} /> : null}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("subtitle")} actions={<IcsExportButton events={all} now={now} />} />
      <CalendarToolbar
        views={views}
        view={view}
        title={monthTitle(selected, tag)}
        step={view === "week" ? "week" : "month"}
        pickable={!wide}
        selected={selected}
        onView={(next) => url.update({ view: next === "week" ? "month" : next })}
        onPrevious={() => move(-1)}
        onNext={() => move(1)}
        onToday={() => url.update({ date: null })}
        onPickDate={(key) => url.update({ date: key })}
      />
      {body}
      <EventDetailsDialog event={dialogEvent} onClose={() => setDialog(null)} />
      <DayEventsDialog
        dayKey={dayKey}
        events={dayKey ? (eventsByDay.get(dayKey) ?? []) : []}
        onOpen={open}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}
