"use client";

import { useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import type { CalendarService } from "../services/calendar.service";
import type { CalendarEntry, CalendarView } from "../types";
import { CalendarExportButton } from "./CalendarExportButton";

export type CalendarState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "success"; calendar: CalendarView };

export type CalendarDisplayView = "month" | "week";
export type CalendarPeriodDirection = "previous" | "next";

export interface CalendarViewProps {
  state: CalendarState;
  view: CalendarDisplayView;
  periodLabel: string;
  period?: { startsAt: Date; endsAt: Date };
  onRetry: () => void;
  onViewChange: (view: CalendarDisplayView) => void;
  onPeriodChange: (direction: CalendarPeriodDirection) => void;
  exportService?: Pick<CalendarService, "exportCalendar">;
}

function formatRange(startsAt: Date, endsAt: Date, timezone: string): string {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${formatter.format(new Date(startsAt))} – ${formatter.format(new Date(endsAt))}`;
}

function CalendarEntries({
  calendar,
  entries,
  onSelect,
}: {
  calendar: CalendarView;
  entries: CalendarView["entries"];
  onSelect: (entry: CalendarEntry) => void;
}) {
  return (
    <ul aria-label="Calendar activities" className="flex flex-col gap-3">
      {entries.map((entry) => (
        <li key={entry.id}>
          <SurfaceCard className="flex flex-col gap-2 p-5">
            <h2 className="text-base font-semibold leading-6 text-heading">
              <button
                type="button"
                aria-label={`View details for ${entry.activityTitle}`}
                aria-haspopup="dialog"
                className="rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                onClick={() => onSelect(entry)}
              >
                {entry.activityTitle}
              </button>
            </h2>
            <span className="w-fit rounded-pill bg-surface-muted px-3 py-1 text-sm font-medium text-text">
              {entry.status}
            </span>
            {entry.status === "Confirmed" && entry.conflict ? (
              <span role="status" className="text-sm font-medium text-danger">
                Schedule conflict
              </span>
            ) : null}
            <p className="text-sm text-text-muted">
              {formatRange(entry.startsAt, entry.endsAt, calendar.timezone)}
            </p>
            {entry.location ? <p className="text-sm text-text-muted">{entry.location}</p> : null}
          </SurfaceCard>
        </li>
      ))}
    </ul>
  );
}

/** Renders the loading, empty, retryable-error, and successful calendar states. */
export function CalendarView({
  state,
  view,
  periodLabel,
  period,
  onRetry,
  onViewChange,
  onPeriodChange,
  exportService,
}: CalendarViewProps) {
  const [selectedEntry, setSelectedEntry] = useState<CalendarEntry | null>(null);
  const entries = state.kind === "success"
    ? state.calendar.entries.filter((entry) =>
      !period || (entry.startsAt < period.endsAt && entry.endsAt > period.startsAt))
    : [];
  let content;
  if (state.kind === "loading") {
    content = (
      <div role="status" aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">Loading calendar</span>
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-28 w-full rounded-card" />
        ))}
      </div>
    );
  } else if (state.kind === "error") {
    content = (
      <div role="alert">
        <ErrorState
          title="Calendar unavailable"
          description={state.message}
          retryLabel="Try again"
          onRetry={onRetry}
        />
      </div>
    );
  } else if (entries.length === 0) {
    content = (
      <EmptyState
        title="No activities scheduled"
        description="Activities you are registered for or follow will appear here."
      />
    );
  } else {
  content = <CalendarEntries calendar={state.calendar} entries={entries} onSelect={setSelectedEntry} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-3">
          <Button
            aria-label="Previous period"
            variant="outline"
            size="sm"
            onClick={() => onPeriodChange("previous")}
          >
            Previous
          </Button>
          <p aria-live="polite" aria-atomic="true" className="min-w-40 text-center font-semibold text-heading">
            {periodLabel}
          </p>
          <Button aria-label="Next period" variant="outline" size="sm" onClick={() => onPeriodChange("next")}>
            Next
          </Button>
        </div>
        <div role="group" aria-label="Calendar display" className="flex gap-2">
          <Button
            variant={view === "month" ? "primary" : "outline"}
            aria-pressed={view === "month"}
            onClick={() => onViewChange("month")}
          >
            Month view
          </Button>
          <Button
            variant={view === "week" ? "primary" : "outline"}
            aria-pressed={view === "week"}
            onClick={() => onViewChange("week")}
          >
            Week view
          </Button>
        </div>
      </div>
      <CalendarExportButton service={exportService} />
      {content}
      <Dialog
        open={selectedEntry !== null}
        title={selectedEntry?.activityTitle ?? ""}
        description="Calendar activity details"
        onClose={() => setSelectedEntry(null)}
      >
        {selectedEntry ? (
          <div className="space-y-3">
            <p><span className="font-semibold">Status:</span> {selectedEntry.status}</p>
            <p>
              <span className="font-semibold">Session time:</span>{" "}
              {formatRange(selectedEntry.startsAt, selectedEntry.endsAt, state.kind === "success" ? state.calendar.timezone : "UTC")}
            </p>
            {selectedEntry.location ? <p><span className="font-semibold">Location:</span> {selectedEntry.location}</p> : null}
            {selectedEntry.accessLink ? (
              <p>
                <span className="font-semibold">Online access:</span>{" "}
                <a className="underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring" href={selectedEntry.accessLink} target="_blank" rel="noopener noreferrer">
                  Open activity link
                </a>
              </p>
            ) : null}
            <Button variant="outline" onClick={() => setSelectedEntry(null)}>Close</Button>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
