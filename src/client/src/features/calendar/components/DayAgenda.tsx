"use client";

import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { INTL_TAG, parseLocale } from "@/i18n/config";
import { hhmm } from "../lib/dates";
import type { CalendarEvent } from "../lib/events";
import { longDay } from "../lib/format";
import { StatusChip, useEventLabel } from "./EventChip";
import { eventCta } from "./EventDetails";

/** One event as a card: title (two lines at most), time, status and a small action. */
export function EventCard({ event, onOpen }: { event: CalendarEvent; onOpen: (event: CalendarEvent) => void }) {
  const t = useTranslations("calendar");
  const label = useEventLabel()(event);
  const cta = eventCta(event);
  return (
    <li className="flex items-center gap-3.5 rounded-card border border-divider bg-surface p-4 shadow-xs">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <button
          type="button"
          aria-label={label}
          onClick={() => onOpen(event)}
          className="line-clamp-2 min-h-11 text-left text-base font-semibold leading-snug text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          {event.title}
        </button>
        <p className="text-sm leading-relaxed text-text-muted">
          <span className="tabular-nums">{event.allDay ? t("event.allDay") : `${hhmm(event.start)}–${hhmm(event.end)}`}</span>
          {event.sessionCount && event.sessionCount > 1 ? ` · ${t("event.session", { index: event.sessionIndex ?? 1, count: event.sessionCount })}` : ""}
          {event.location ? ` · ${event.location}` : ""}
        </p>
        <StatusChip status={event.status} />
      </div>
      <Button href={event.registrationUrl} size="sm" variant={cta === "register" ? "primary" : "outline"} className="shrink-0">
        {t(`details.${cta}`)}<span className="sr-only">: {event.title}</span>
      </Button>
    </li>
  );
}

/** What is on one day: a heading with the date and the count, then the events, or a friendly empty state. */
export function DayAgenda({ dayKey, events, onOpen }: { dayKey: string; events: CalendarEvent[]; onOpen: (event: CalendarEvent) => void }) {
  const t = useTranslations("calendar");
  const tag = INTL_TAG[parseLocale(useLocale())];
  return (
    <section aria-label={longDay(dayKey, tag)} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-lg font-bold text-heading">{longDay(dayKey, tag)}</h2>
        <p className="text-sm text-text-muted">{t("day.count", { count: events.length })}</p>
      </div>
      {events.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-border-subtle bg-surface px-4 py-8 text-center">
          <p className="font-semibold text-heading">{t("day.empty")}</p>
          <p className="text-sm text-text-muted">{t("day.emptyHint")}</p>
          <Button href="/student/activities" variant="outline" size="sm">{t("day.browse")}</Button>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {events.map((event) => (
            <EventCard key={event.id} event={event} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Agenda view: every day that has events, in order, each with its cards. */
export function AgendaList({ days, onOpen }: { days: [string, CalendarEvent[]][]; onOpen: (event: CalendarEvent) => void }) {
  const t = useTranslations("calendar");
  if (days.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-border-subtle bg-surface px-4 py-10 text-center">
        <p className="font-semibold text-heading">{t("agenda.empty")}</p>
        <p className="text-sm text-text-muted">{t("agenda.emptyHint")}</p>
        <Button href="/student/activities" variant="outline" size="sm">{t("day.browse")}</Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {days.map(([key, events]) => (
        <DayAgenda key={key} dayKey={key} events={events} onOpen={onOpen} />
      ))}
    </div>
  );
}
