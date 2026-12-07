"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef } from "react";
import { addDays, buildMonthGrid, parseDayKey, sameMonth, startOfWeek, weekDays } from "../lib/dates";
import { monthTitle, weekdayShort } from "../lib/format";
import type { CalendarEvent } from "../lib/events";
import { DayCell } from "./DayCell";

interface MonthGridProps {
  /** Any day of the month to show. */
  monthOf: string;
  selected: string;
  today: string;
  eventsByDay: Map<string, CalendarEvent[]>;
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
export function MonthGrid({ monthOf, selected, today, eventsByDay, compact, limit, tag, onSelect, onActivate, onOpenEvent }: MonthGridProps) {
  const t = useTranslations("calendar");
  const { year, month } = parseDayKey(monthOf);
  const grid = useMemo(() => buildMonthGrid(year, month), [year, month]);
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
      {grid.map((week) => (
        <div key={week[0]!.key} role="row" className="grid grid-cols-7 [&>*:nth-child(7n)]:border-r-0">
          {week.map((day) => (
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
              onActivate={onActivate}
              onOpenEvent={onOpenEvent}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
