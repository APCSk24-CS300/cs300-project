"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/libs/cn";
import { EVENT_STATUSES, STATUS_CONFIG, type EventStatus } from "../lib/event-status";

interface CalendarFiltersProps {
  show: ReadonlySet<EventStatus>;
  counts: Record<EventStatus, number>;
  onChange: (show: ReadonlySet<EventStatus>) => void;
}

/** One toggle per status, with its swatch and how many events it has in view. All on by default. */
export function CalendarFilters({ show, counts, onChange }: CalendarFiltersProps) {
  const t = useTranslations("calendar");
  function toggle(status: EventStatus) {
    const next = new Set(show);
    if (next.has(status)) next.delete(status);
    else next.add(status);
    onChange(next);
  }
  return (
    <div role="group" aria-label={t("filters.group")} className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold text-text-muted">{t("filters.label")}</span>
      {EVENT_STATUSES.map((status) => {
        const on = show.has(status);
        return (
          <button
            key={status}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(status)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-pill border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring lg:min-h-9",
              on ? "border-primary bg-info-surface text-heading" : "border-border-subtle bg-surface text-text-muted",
            )}
          >
            <span aria-hidden="true" className={cn("size-3 rounded-sm", STATUS_CONFIG[status].swatch, !on && "opacity-50")} />
            <span>{t(STATUS_CONFIG[status].labelKey)}</span>
            <span className="rounded-pill bg-surface-muted px-1.5 text-xs font-semibold tabular-nums text-text">{counts[status]}</span>
          </button>
        );
      })}
    </div>
  );
}
