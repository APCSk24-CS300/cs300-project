"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/libs/cn";
import { hhmm } from "../lib/dates";
import { STATUS_CONFIG, type EventStatus } from "../lib/event-status";
import type { CalendarEvent } from "../lib/events";

/** The status as a pill: its own fill and border, and the word, so colour is never the only signal. */
export function StatusChip({ status, className }: { status: EventStatus; className?: string }) {
  const t = useTranslations("calendar");
  return (
    <span className={cn("inline-flex w-fit items-center rounded-pill px-2.5 py-0.5 text-xs font-semibold", STATUS_CONFIG[status].chip, className)}>
      {t(STATUS_CONFIG[status].labelKey)}
    </span>
  );
}

/** "09:00, Title, Following": the name a screen reader hears for an event. */
export function useEventLabel() {
  const t = useTranslations("calendar");
  return (event: CalendarEvent) =>
    t("event.label", { time: event.allDay ? t("event.allDay") : hhmm(event.start), title: event.title, status: t(STATUS_CONFIG[event.status].labelKey) }) +
    (event.sessionCount && event.sessionCount > 1 ? `, ${t("event.session", { index: event.sessionIndex ?? 1, count: event.sessionCount })}` : "");
}

/** "2/4" for one session of an activity that has several separate ones. */
export function SessionBadge({ event }: { event: CalendarEvent }) {
  if (!event.sessionCount || event.sessionCount < 2) return null;
  return (
    <span aria-hidden="true" className="shrink-0 rounded-sm bg-black/10 px-1 text-[0.6875rem] font-semibold tabular-nums">
      {event.sessionIndex}/{event.sessionCount}
    </span>
  );
}

/**
 * One event in a day cell: `[HH:mm] title` on one line, truncated. In a compact cell it is a small
 * bar without text (the day's list below the grid carries the titles), so it is not a control.
 */
export function EventChip({ event, compact, onOpen }: { event: CalendarEvent; compact: boolean; onOpen: (event: CalendarEvent) => void }) {
  const label = useEventLabel()(event);
  if (compact) {
    return <span aria-hidden="true" className={cn("block h-2 w-full rounded-sm", STATUS_CONFIG[event.status].chip)} />;
  }
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(click) => {
        click.stopPropagation();
        onOpen(event);
      }}
      className={cn(
        "flex min-h-6 w-full min-w-0 items-center gap-1 rounded-md px-1.5 text-left text-xs leading-tight focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring",
        STATUS_CONFIG[event.status].chip,
      )}
    >
      {event.allDay ? null : <span className="shrink-0 font-semibold tabular-nums">{hhmm(event.start)}</span>}
      <span className="min-w-0 flex-1 truncate">{event.title}</span>
      <SessionBadge event={event} />
    </button>
  );
}
