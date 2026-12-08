"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/libs/cn";
import { dayKeyOf } from "../lib/dates";
import { lastDayOf } from "../lib/events";
import { longDay } from "../lib/format";
import { STATUS_CONFIG } from "../lib/event-status";
import { SPAN_BAR_HEIGHT, type SpanSegment } from "../lib/spans";

/**
 * One piece of a multi-day event in the week overlay. The ends are rounded (7px) only where the
 * event really starts or ends; where it goes on into the next or the previous week the edge is
 * square and has a small arrow, so it reads as one event.
 */
export function SpanBar({ segment, tag, onOpen }: { segment: SpanSegment; tag: string; onOpen: (event: SpanSegment["event"]) => void }) {
  const t = useTranslations("calendar");
  const { event, startCol, endCol, continuesBefore, continuesAfter, lane } = segment;
  const label = t("event.spanLabel", {
    title: event.title,
    from: longDay(dayKeyOf(event.start), tag),
    to: longDay(lastDayOf(event), tag),
    status: t(STATUS_CONFIG[event.status].labelKey),
  });
  return (
    <button
      type="button"
      aria-label={label}
      data-span={event.id}
      onClick={(click) => {
        click.stopPropagation();
        onOpen(event);
      }}
      style={{ gridColumn: `${startCol} / ${endCol + 1}`, gridRow: lane, height: SPAN_BAR_HEIGHT }}
      className={cn(
        "pointer-events-auto flex min-w-0 items-center gap-1 px-1.5 text-left text-xs leading-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring",
        STATUS_CONFIG[event.status].chip,
        continuesBefore ? "rounded-l-none border-l-0" : "ml-1 rounded-l-[7px]",
        continuesAfter ? "rounded-r-none border-r-0" : "mr-1 rounded-r-[7px]",
      )}
    >
      {continuesBefore ? <span aria-hidden="true" className="shrink-0 font-bold">‹</span> : null}
      <span className="min-w-0 flex-1 truncate">{event.title}</span>
      {continuesAfter ? <span aria-hidden="true" className="shrink-0 font-bold">›</span> : null}
    </button>
  );
}
