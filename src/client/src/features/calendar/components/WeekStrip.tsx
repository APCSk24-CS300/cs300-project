"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";
import { cn } from "@/libs/cn";
import { STATUS_CONFIG } from "../lib/event-status";
import type { CalendarEvent } from "../lib/events";
import { dayNumber, longDay, shortRange, weekdayNarrow } from "../lib/format";

interface WeekStripProps {
  days: string[];
  selected: string;
  today: string;
  eventsByDay: Map<string, CalendarEvent[]>;
  tag: string;
  onSelect: (dayKey: string) => void;
  /** A swipe: -1 for the previous week, 1 for the next. */
  onSwipe: (direction: -1 | 1) => void;
}

/** The mobile week: seven days with up to two status dots each. Swipe sideways to change week. */
export function WeekStrip({ days, selected, today, eventsByDay, tag, onSelect, onSwipe }: WeekStripProps) {
  const t = useTranslations("calendar");
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      role="group"
      aria-label={t("weekStrip.label", { date: shortRange(days[0]!, tag) })}
      onTouchStart={(touch) => {
        const point = touch.touches[0];
        start.current = point ? { x: point.clientX, y: point.clientY } : null;
      }}
      onTouchEnd={(touch) => {
        const point = touch.changedTouches[0];
        const from = start.current;
        start.current = null;
        if (!point || !from) return;
        const dx = point.clientX - from.x;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(point.clientY - from.y) * 1.5) onSwipe(dx < 0 ? 1 : -1);
      }}
      className="grid grid-cols-7 gap-1 rounded-card border border-divider bg-surface p-2 shadow-xs"
    >
      {days.map((key) => {
        const events = eventsByDay.get(key) ?? [];
        const dots = [...new Set(events.map((event) => event.status))].slice(0, 2);
        const isSelected = key === selected;
        const isToday = key === today;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={isSelected}
            aria-current={isToday ? "date" : undefined}
            aria-label={t("weekStrip.day", { date: longDay(key, tag), count: events.length })}
            onClick={() => onSelect(key)}
            className="flex min-h-11 min-w-0 flex-col items-center gap-1 rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
          >
            <span aria-hidden="true" className="text-xs font-semibold uppercase text-text-muted">{weekdayNarrow(key, tag)}</span>
            <span
              aria-hidden="true"
              className={cn(
                "inline-flex size-10 items-center justify-center rounded-full text-sm font-semibold tabular-nums",
                isSelected ? "bg-gradient-to-r from-primary to-primary-dark text-on-primary"
                : isToday ? "border-2 border-primary-navy text-heading"
                : "text-heading",
              )}
            >
              {dayNumber(key)}
            </span>
            <span aria-hidden="true" className="flex h-2 items-center gap-1">
              {dots.map((status) => (
                <span key={status} className={cn("size-2 rounded-full", STATUS_CONFIG[status].swatch)} />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}
