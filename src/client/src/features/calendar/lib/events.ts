import type { DiscoverySummary } from "@/features/activity-discovery/types";
import type { CalendarEntry } from "../types";
import { dayKeyOf, daysBetween, hhmm } from "./dates";
import { deriveEventStatus, STATUS_CONFIG, type EventStatus } from "./event-status";

export interface CalendarEvent {
  id: string;
  activityId: string;
  title: string;
  start: Date;
  end: Date;
  /** Runs from midnight to midnight (or 23:59): shown without a time. */
  allDay: boolean;
  /** Which session this is, for an activity with several separate sessions ("2/4"). Absent otherwise. */
  sessionIndex?: number;
  sessionCount?: number;
  location: string | null;
  category: string | null;
  status: EventStatus;
  /** Only for events that can still be registered for. */
  placesLeft: number | null;
  /** A waiting-list registration is "registered" here; this tells the details which one it is. */
  waitlisted: boolean;
  registrationUrl: string;
}

/** From local midnight to the next midnight (or 23:59), so there is no time of day to show. */
export function isAllDay(start: Date, end: Date): boolean {
  return hhmm(start) === "00:00" && (hhmm(end) === "00:00" || hhmm(end) === "23:59") && end.getTime() > start.getTime();
}

/** The last day an event touches: an end exactly at midnight belongs to the day before. */
export function lastDayOf(event: Pick<CalendarEvent, "start" | "end">): string {
  return dayKeyOf(new Date(Math.max(event.start.getTime(), event.end.getTime() - 1)));
}

export const isMultiSession = (event: Pick<CalendarEvent, "sessionCount">) => (event.sessionCount ?? 0) > 1;

/**
 * A continuous event over several days (one date range) is drawn as a bar across the days. The
 * separate sessions of an activity are never joined: each one stays a chip on its own day.
 */
export function isSpan(event: CalendarEvent): boolean {
  return !isMultiSession(event) && dayKeyOf(event.start) !== lastDayOf(event);
}

export const activityUrl = (activityId: string) => `/student/activities/${encodeURIComponent(activityId)}`;

/**
 * Registered and followed entries come from the calendar API, which has no date range: the caller
 * filters by day. An activity with several sessions gives one event per session: "Title (Session 2)".
 */
export function eventsFromEntries(entries: CalendarEntry[], now: Date): CalendarEvent[] {
  const sessionsOf = new Map<string, CalendarEntry[]>();
  for (const entry of entries) {
    if (entry.entryType !== "SelectedSession") continue;
    sessionsOf.set(entry.activityId, [...(sessionsOf.get(entry.activityId) ?? []), entry]);
  }
  for (const list of sessionsOf.values()) list.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  const events: CalendarEvent[] = [];
  for (const entry of entries) {
    const status = deriveEventStatus({
      end: entry.endsAt,
      now,
      registration: entry.status === "Confirmed" ? "confirmed" : entry.status === "Waitlisted" ? "pending" : null,
      followed: entry.status === "Followed",
      registrationOpen: false,
    });
    if (!status) continue;
    const sessions = sessionsOf.get(entry.activityId) ?? [];
    const number = sessions.findIndex((candidate) => candidate.id === entry.id) + 1;
    events.push({
      id: entry.id,
      activityId: entry.activityId,
      title: entry.activityTitle,
      start: entry.startsAt,
      end: entry.endsAt,
      allDay: isAllDay(entry.startsAt, entry.endsAt),
      ...(sessions.length > 1 && number > 0 ? { sessionIndex: number, sessionCount: sessions.length } : {}),
      location: entry.location,
      category: null,
      status,
      placesLeft: null,
      waitlisted: entry.status === "Waitlisted",
      registrationUrl: activityUrl(entry.activityId),
    });
  }
  return events;
}

/** Activities open for registration that the student neither joined nor follows (those come with the calendar). */
export function eventsFromOpenActivities(activities: DiscoverySummary[], now: Date): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const activity of activities) {
    if (!activity.startsAt || activity.myRegistration || activity.isFollowed) continue;
    const start = new Date(activity.startsAt);
    const end = activity.endsAt ? new Date(activity.endsAt) : start;
    const status = deriveEventStatus({
      end,
      now,
      registration: null,
      followed: false,
      registrationOpen: activity.registrationState === "open",
    });
    if (!status) continue;
    events.push({
      id: `open-${activity.id}`,
      activityId: activity.id,
      title: activity.title,
      start,
      end,
      allDay: isAllDay(start, end),
      location: activity.location,
      category: activity.category || null,
      status,
      placesLeft: activity.availableSeats,
      waitlisted: false,
      registrationUrl: activityUrl(activity.id),
    });
  }
  return events;
}

const byTime = (a: CalendarEvent, b: CalendarEvent) =>
  a.start.getTime() - b.start.getTime() || STATUS_CONFIG[a.status].order - STATUS_CONFIG[b.status].order;

/** Events by day key; an event that runs past midnight appears on each day it touches. */
export function groupEventsByDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const days = new Map<string, CalendarEvent[]>();
  for (const event of [...events].sort(byTime)) {
    const first = dayKeyOf(event.start);
    const last = lastDayOf(event);
    const span = Math.min(daysBetween(first, last), 31);
    for (let offset = 0; offset <= span; offset += 1) {
      const key = offset === 0 ? first : dayKeyOf(new Date(event.start.getTime() + offset * 86_400_000));
      days.set(key, [...(days.get(key) ?? []), event]);
    }
  }
  return days;
}

/** The next events the student takes part in or follows, soonest first. */
export function upNext(events: CalendarEvent[], now: Date, count = 3): CalendarEvent[] {
  return events
    .filter((event) => (event.status === "registered" || event.status === "following") && event.end.getTime() >= now.getTime())
    .sort(byTime)
    .slice(0, count);
}

export function countByStatus(events: CalendarEvent[]): Record<EventStatus, number> {
  const counts: Record<EventStatus, number> = { registered: 0, following: 0, open: 0, past: 0 };
  for (const event of events) counts[event.status] += 1;
  return counts;
}
