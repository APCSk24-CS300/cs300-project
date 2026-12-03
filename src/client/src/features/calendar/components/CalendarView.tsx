"use client";

import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import type { CalendarViewDTO } from "../types";

export type CalendarState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "success"; calendar: CalendarViewDTO };

export type CalendarDisplayView = "month" | "week";
export type CalendarPeriodDirection = "previous" | "next";

export interface CalendarViewProps {
  state: CalendarState;
  view: CalendarDisplayView;
  periodLabel: string;
  onRetry: () => void;
  onViewChange: (view: CalendarDisplayView) => void;
  onPeriodChange: (direction: CalendarPeriodDirection) => void;
}

function formatRange(startsAt: string, endsAt: string, timezone: string): string {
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

function CalendarEntries({ calendar }: { calendar: CalendarViewDTO }) {
  return (
    <ul aria-label="Calendar activities" className="flex flex-col gap-3">
      {calendar.entries.map((entry) => (
        <li key={entry.id}>
          <SurfaceCard className="flex flex-col gap-2 p-5">
            <h2 className="text-base font-semibold leading-6 text-heading">{entry.activityTitle}</h2>
            <span className="w-fit rounded-pill bg-surface-muted px-3 py-1 text-sm font-medium text-text">
              {entry.status}
            </span>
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
export function CalendarView({ state, onRetry }: CalendarViewProps) {
  if (state.kind === "loading") {
    return (
      <div role="status" aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">Loading calendar</span>
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-28 w-full rounded-card" />
        ))}
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div role="alert">
        <ErrorState
          title="Calendar unavailable"
          description={state.message}
          retryLabel="Try again"
          onRetry={onRetry}
        />
      </div>
    );
  }

  if (state.calendar.entries.length === 0) {
    return (
      <EmptyState
        title="No activities scheduled"
        description="Activities you are registered for or follow will appear here."
      />
    );
  }

  return <CalendarEntries calendar={state.calendar} />;
}
