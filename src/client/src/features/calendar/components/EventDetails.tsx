"use client";

import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { INTL_TAG, parseLocale } from "@/i18n/config";
import { hhmm } from "../lib/dates";
import { downloadIcs } from "../lib/download-ics";
import type { CalendarEvent } from "../lib/events";
import { dayKeyOf } from "../lib/dates";
import { longDayYear } from "../lib/format";
import { StatusChip, useEventLabel } from "./EventChip";

/** Registered and past events are viewed; following and open ones are registered for. */
export function eventCta(event: CalendarEvent): "view" | "register" {
  return event.status === "following" || event.status === "open" ? "register" : "view";
}

/** A centred panel on a wide screen, a sheet from the bottom edge on a phone (and clear of the home bar). */
const SHEET =
  "max-sm:mb-0 max-sm:mt-auto max-sm:max-h-[85dvh] max-sm:w-full max-sm:max-w-none max-sm:overflow-y-auto max-sm:rounded-b-none max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]";

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-4">
      <dt className="shrink-0 text-sm font-semibold text-text-muted sm:w-24">{term}</dt>
      <dd className="min-w-0 break-words leading-relaxed text-text">{children}</dd>
    </div>
  );
}

/** The same content in the popup on a wide screen and the bottom sheet on a phone. */
export function EventDetailsDialog({ event, onClose }: { event: CalendarEvent | null; onClose: () => void }) {
  const t = useTranslations("calendar");
  const tag = INTL_TAG[parseLocale(useLocale())];
  const cta = event ? eventCta(event) : "view";
  return (
    <Dialog open={event !== null} title={event?.title ?? ""} description={t("details.label")} onClose={onClose} className={SHEET}>
      {event ? (
        <div className="mt-4 flex flex-col gap-5">
          <dl className="flex flex-col gap-3.5">
            <Row term={t("details.status")}>
              <span className="inline-flex flex-wrap items-center gap-2">
                <StatusChip status={event.status} />
                {event.waitlisted ? <span className="text-sm">{t("event.waitlisted")}</span> : null}
              </span>
            </Row>
            <Row term={t("details.when")}>
              {longDayYear(dayKeyOf(event.start), tag)}, <span className="tabular-nums">{hhmm(event.start)}–{hhmm(event.end)}</span>
            </Row>
            {event.location ? <Row term={t("details.where")}>{event.location}</Row> : null}
            {event.category ? <Row term={t("details.category")}>{event.category}</Row> : null}
            {event.placesLeft !== null ? <Row term={t("details.places")}>{t("details.placesValue", { count: event.placesLeft })}</Row> : null}
          </dl>
          <div className="flex flex-col-reverse items-center justify-center gap-3 pt-1 sm:flex-row sm:justify-center">
            <Button variant="outline" onClick={() => downloadIcs([event], `${event.id}.ics`)}>{t("details.addToCalendar")}</Button>
            <Button href={event.registrationUrl}>{t(`details.${cta}`)}</Button>
          </div>
          <Button variant="ghost" onClick={onClose}>{t("details.close")}</Button>
        </div>
      ) : null}
    </Dialog>
  );
}

/** All of a day's events, from "+N more" or a click on a day. */
export function DayEventsDialog({ dayKey, events, onOpen, onClose }: { dayKey: string | null; events: CalendarEvent[]; onOpen: (event: CalendarEvent) => void; onClose: () => void }) {
  const t = useTranslations("calendar");
  const tag = INTL_TAG[parseLocale(useLocale())];
  const label = useEventLabel();
  return (
    <Dialog open={dayKey !== null} title={dayKey ? longDayYear(dayKey, tag) : ""} description={t("day.count", { count: events.length })} onClose={onClose} className={SHEET}>
      <ul className="mt-4 flex flex-col gap-3">
        {events.map((event) => (
          <li key={event.id}>
            <button
              type="button"
              aria-label={label(event)}
              onClick={() => onOpen(event)}
              className="flex min-h-11 w-full flex-col gap-2 rounded-xl border border-divider bg-surface p-3.5 text-left hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <span className="line-clamp-2 font-semibold leading-snug text-heading">{event.title}</span>
              <span className="flex flex-wrap items-center gap-2.5 text-sm text-text-muted">
                <span className="tabular-nums">{hhmm(event.start)}–{hhmm(event.end)}</span>
                <StatusChip status={event.status} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" className="mt-3 w-full" onClick={onClose}>{t("details.close")}</Button>
    </Dialog>
  );
}
