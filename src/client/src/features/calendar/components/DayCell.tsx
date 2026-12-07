"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/libs/cn";
import { dayNumber, longDay } from "../lib/format";
import type { CalendarEvent } from "../lib/events";
import { EventChip } from "./EventChip";

interface DayCellProps {
  dayKey: string;
  inMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  /** The one cell in the grid that is in the Tab order (the others are reached with the arrow keys). */
  tabbable: boolean;
  events: CalendarEvent[];
  /** Compact cells (tablet) show bars without titles. */
  compact: boolean;
  /** How many events show before "+N more". */
  limit: number;
  tag: string;
  /** Multi-day bars that cross this day (drawn by the week overlay, so only counted here). */
  spanCount?: number;
  /** Space kept free above the chips for the week's bars. */
  reserve?: number;
  onActivate: (dayKey: string) => void;
  onOpenEvent: (event: CalendarEvent) => void;
}

export function DayCell({ dayKey, inMonth, isToday, isSelected, tabbable, events, compact, limit, tag, spanCount = 0, reserve = 0, onActivate, onOpenEvent }: DayCellProps) {
  const t = useTranslations("calendar");
  const shown = events.slice(0, limit);
  const hidden = events.length - shown.length;
  const label = `${t("grid.dayLabel", { date: longDay(dayKey, tag), count: events.length + spanCount })}${isToday ? `, ${t("grid.today")}` : ""}`;
  return (
    <div
      role="gridcell"
      aria-label={label}
      aria-selected={isSelected}
      data-day={dayKey}
      tabIndex={tabbable ? 0 : -1}
      onClick={() => onActivate(dayKey)}
      onKeyDown={(key) => {
        if (key.target === key.currentTarget && (key.key === "Enter" || key.key === " ")) {
          key.preventDefault();
          onActivate(dayKey);
        }
      }}
      className={cn(
        "flex min-h-[84px] min-w-0 cursor-pointer flex-col gap-1 border-b border-r border-divider p-1 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring lg:min-h-[120px] lg:p-1.5",
        inMonth ? "bg-surface" : "bg-surface-muted",
        isToday && "bg-info-surface",
        isSelected && "ring-2 ring-inset ring-primary/60",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex size-7 items-center justify-center self-start rounded-full text-sm font-semibold tabular-nums",
          isToday ? "bg-primary-navy text-on-primary" : inMonth ? "text-heading" : "text-text-muted",
        )}
      >
        {dayNumber(dayKey)}
      </span>
      <div className="flex min-w-0 flex-col gap-1" style={reserve > 0 ? { paddingTop: reserve } : undefined}>
        {shown.map((event) => (
          <EventChip key={event.id} event={event} compact={compact} onOpen={onOpenEvent} />
        ))}
        {hidden > 0 ? (
          compact ? (
            <span aria-hidden="true" className="text-xs font-semibold text-primary">{t("grid.moreShort", { count: hidden })}</span>
          ) : (
            <button
              type="button"
              onClick={(click) => {
                click.stopPropagation();
                onActivate(dayKey);
              }}
              className="min-h-6 w-fit rounded-md px-1.5 text-left text-xs font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
            >
              {t("grid.more", { count: hidden })}
            </button>
          )
        ) : null}
      </div>
    </div>
  );
}
