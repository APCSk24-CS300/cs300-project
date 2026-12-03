"use client";

import { useState } from "react";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { createCalendarService, type CalendarService } from "../services/calendar.service";
import type { CalendarView as CalendarData } from "../types";
import { CalendarView, type CalendarDisplayView, type CalendarPeriodDirection, type CalendarState } from "./CalendarView";

const TIMEZONE = "Asia/Ho_Chi_Minh";
const DAY_MS = 24 * 60 * 60 * 1000;
const calendarService = createCalendarService();

interface CalendarPeriod {
  startsAt: Date;
  endsAt: Date;
  label: string;
}

function calendarDateParts(value: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
    day: Number(parts.find((part) => part.type === "day")?.value),
  };
}

function vietnamMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, -7));
}

function periodFor(anchor: Date, view: CalendarDisplayView): CalendarPeriod {
  const { year, month, day } = calendarDateParts(anchor);
  if (view === "month") {
    const startsAt = vietnamMidnight(year, month, 1);
    const endsAt = vietnamMidnight(year, month + 1, 1);
    const label = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      month: "long",
      year: "numeric",
    }).format(new Date(Date.UTC(year, month - 1, 1)));
    return { startsAt, endsAt, label };
  }

  const anchorDay = new Date(Date.UTC(year, month - 1, day));
  const daysSinceMonday = (anchorDay.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(year, month - 1, day - daysSinceMonday));
  const startsAt = vietnamMidnight(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
  const endsAt = new Date(startsAt.getTime() + 7 * DAY_MS);
  const endDate = new Date(endsAt.getTime() - DAY_MS);
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const startParts = calendarDateParts(startsAt);
  const endParts = calendarDateParts(endDate);
  const label = startParts.month === endParts.month && startParts.year === endParts.year
    ? `${startParts.day}-${endParts.day} ${dateLabel.format(startsAt).replace(/^\d+\s/, "")}`
    : `${dateLabel.format(startsAt)} – ${dateLabel.format(endDate)}`;
  return { startsAt, endsAt, label };
}

function shiftAnchor(anchor: Date, view: CalendarDisplayView, direction: CalendarPeriodDirection): Date {
  const { year, month, day } = calendarDateParts(anchor);
  const amount = direction === "next" ? 1 : -1;
  if (view === "week") return new Date(Date.UTC(year, month - 1, day + amount * 7, 12));

  const firstOfTargetMonth = new Date(Date.UTC(year, month - 1 + amount, 1, 12));
  const targetYear = firstOfTargetMonth.getUTCFullYear();
  const targetMonth = firstOfTargetMonth.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay), 12));
}

function stateFromResource(resource: Resource<CalendarData>): CalendarState {
  if (resource.status === "loading") return { kind: "loading" };
  if (resource.status !== "success" || !resource.data) {
    const message = resource.error instanceof Error && resource.error.message
      ? resource.error.message
      : "Calendar data is temporarily unavailable. Please try again.";
    return { kind: "error", message };
  }
  return { kind: "success", calendar: resource.data };
}

export function CalendarPageView({ service = calendarService }: { service?: CalendarService }) {
  const resource = useAsyncResource(() => service.getCalendar(), ["calendar"]);
  const [view, setView] = useState<CalendarDisplayView>("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const period = periodFor(anchor, view);

  return (
    <CalendarView
      state={stateFromResource(resource)}
      view={view}
      periodLabel={period.label}
      period={period}
      onRetry={resource.retry}
      onViewChange={setView}
      onPeriodChange={(direction) => setAnchor((current) => shiftAnchor(current, view, direction))}
    />
  );
}
