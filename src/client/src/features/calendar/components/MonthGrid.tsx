"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef } from "react";
import { addDays, buildMonthGrid, parseDayKey, sameMonth, startOfWeek, weekDays } from "../lib/dates";
import { monthTitle, weekdayShort } from "../lib/format";
import type { CalendarEvent } from "../lib/events";
import { layoutWeekSpans } from "../lib/spans";
import { DayCell } from "./DayCell";
import { SpanBar } from "./SpanBar";

interface MonthGridProps {
  /** Any day of the month to show. */
  monthOf: string;
  selected: string;
  today: string;
  /** Events drawn as chips in their day. */
  eventsByDay: Map<string, CalendarEvent[]>;
  /** Continuous multi-day events, drawn as bars across the days (wide screens only). */
  spans?: CalendarEvent[];
  compact: boolean;
  limit: number;
  tag: string;
  onSelect: (dayKey: string) => void;
  /** A click or Enter on a day. */
  onActivate: (dayKey: string) => void;
  onOpenEvent: (event: CalendarEvent) => void;
}

/**
 * The month as a grid (Monday first, 5 or 6 weeks). One day is in the Tab order; the arrow keys move
 * by a day or a week, Home and End go to the start and end of the week, Enter opens the day.
 */
export function MonthGrid({ monthOf, selected, today, eventsByDay, spans = [], compact, limit, tag, onSelect, onActivate, onOpenEvent }: MonthGridProps) {
  const t = useTranslations("calendar");
  const { year, month } = parseDayKey(monthOf);
  const grid = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const weekSpans = useMemo(() => grid.map((week) => layoutWeekSpans(week.map((day) => day.key), spans)), [grid, spans]);
  const root = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  const first = grid[0]!.find((day) => day.inMonth)?.key ?? grid[0]![0]!.key;
  const tabKey = sameMonth(selected, monthOf) ? selected : first;

  // After a key press moved the day, the focus follows it (also into the next or previous month).
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    root.current?.querySelector<HTMLElement>(`[data-day="${selected}"]`)?.focus();
  }, [selected, monthOf]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-day]");
    if (!cell || event.target !== cell) return;
    const key = cell.dataset.day!;
    const target =
      event.key === "ArrowLeft" ? addDays(key, -1)
      : event.key === "ArrowRight" ? addDays(key, 1)
      : event.key === "ArrowUp" ? addDays(key, -7)
      : event.key === "ArrowDown" ? addDays(key, 7)
      : event.key === "Home" ? startOfWeek(key)
      : event.key === "End" ? addDays(startOfWeek(key), 6)
      : null;
    if (!target) return;
    event.preventDefault();
    moved.current = true;
    onSelect(target);
  }

  return (
    <div
      ref={root}
      role="grid"
      aria-label={t("grid.label", { month: monthTitle(monthOf, tag) })}
      onKeyDown={onKeyDown}
      className="overflow-hidden rounded-card border border-divider bg-surface shadow-xs"
    >
      <div role="row" className="grid grid-cols-7 border-b border-divider bg-surface-muted">
        {weekDays(first).map((key) => (
          <div key={key} role="columnheader" className="px-2 py-2 text-center text-xs font-bold uppercase tracking-wide text-text-muted">
            {weekdayShort(key, tag)}
          </div>
        ))}
      </div>
      {grid.map((week, row) => (
        <div key={week[0]!.key} role="row" className="relative grid grid-cols-7 [&>[role=gridcell]:nth-child(7n)]:border-r-0">
          {weekSpans[row]!.segments.length > 0 ? (
            // Same seven columns as the row, right under the day numbers (cell padding 6 + number 28 + gap 4).
            <div
              role="presentation"
              className="pointer-events-none absolute inset-x-0 top-[38px] z-10 grid"
              style={{ gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gridAutoRows: "24px", rowGap: 3 }}
            >
              {weekSpans[row]!.segments.map((segment) => (
                <SpanBar key={`${segment.event.id}-${segment.startCol}`} segment={segment} tag={tag} onOpen={onOpenEvent} />
              ))}
            </div>
          ) : null}
          {week.map((day, col) => (
            <DayCell
              key={day.key}
              dayKey={day.key}
              inMonth={day.inMonth}
              isToday={day.key === today}
              isSelected={day.key === selected}
              tabbable={day.key === tabKey}
              events={eventsByDay.get(day.key) ?? []}
              compact={compact}
              limit={limit}
              tag={tag}
              reserve={weekSpans[row]!.reserve}
              spanCount={weekSpans[row]!.segments.filter((segment) => segment.startCol <= col + 1 && segment.endCol >= col + 1).length}
              onActivate={onActivate}
              onOpenEvent={onOpenEvent}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
