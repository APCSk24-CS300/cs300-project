"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { INTL_TAG, parseLocale } from "@/i18n/config";
import { dayKeyOf, daysBetween, hhmm, parseDayKey } from "../lib/dates";
import type { CalendarEvent } from "../lib/events";
import { weekdayShort } from "../lib/format";
import { StatusChip, useEventLabel } from "./EventChip";
import { eventCta } from "./EventDetails";

interface UpNextListProps {
  events: CalendarEvent[];
  now: Date;
  onOpen: (event: CalendarEvent) => void;
}

/** The next few events the student joined or follows, as cards that wrap (about 280px each). */
export function UpNextList({ events, now, onOpen }: UpNextListProps) {
  const t = useTranslations("calendar");
  const tag = INTL_TAG[parseLocale(useLocale())];
  const label = useEventLabel();
  const today = dayKeyOf(now);

  function relative(event: CalendarEvent): string {
    if (event.start.getTime() <= now.getTime()) return t("upNext.now");
    const days = daysBetween(today, dayKeyOf(event.start));
    return days <= 0 ? t("upNext.today") : days === 1 ? t("upNext.tomorrow") : t("upNext.inDays", { count: days });
  }

  return (
    <section aria-labelledby="calendar-up-next" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="calendar-up-next" className="text-lg font-bold text-heading">{t("upNext.title")}</h2>
        <Link href="/student/registrations" className="text-sm font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
          {t("upNext.viewRegistrations")}
        </Link>
      </div>
      {events.length === 0 ? (
        <div className="rounded-card border border-dashed border-border-subtle bg-surface px-4 py-6 text-center">
          <p className="font-semibold text-heading">{t("upNext.empty")}</p>
          <p className="text-sm text-text-muted">{t("upNext.emptyHint")}</p>
        </div>
      ) : (
        <ul className="flex flex-wrap gap-3">
          {events.map((event) => {
            const key = dayKeyOf(event.start);
            const cta = eventCta(event);
            return (
              <li key={event.id} className="flex flex-[1_1_280px] gap-3 rounded-card border border-divider bg-surface p-3 shadow-xs">
                <div aria-hidden="true" className="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-info-surface text-primary">
                  <span className="text-xl font-extrabold leading-none tabular-nums">{parseDayKey(key).day}</span>
                  <span className="text-xs font-semibold uppercase">{weekdayShort(key, tag)}</span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <button
                    type="button"
                    aria-label={label(event)}
                    onClick={() => onOpen(event)}
                    className="line-clamp-2 text-left font-semibold leading-snug text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    {event.title}
                  </button>
                  <p className="text-sm text-text-muted">
                    <span className="tabular-nums">{hhmm(event.start)}</span>
                    {event.location ? ` · ${event.location}` : ""}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip status={event.status} />
                    <span className="text-xs font-medium text-text-muted">{relative(event)}</span>
                  </div>
                  <div className="mt-1">
                    <Button href={event.registrationUrl} size="sm" variant={cta === "register" ? "primary" : "outline"}>
                      {t(`details.${cta}`)}<span className="sr-only">: {event.title}</span>
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
