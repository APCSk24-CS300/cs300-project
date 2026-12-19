import { listActivities } from "@/features/activity-discovery/service";
import type { DiscoverySummary } from "@/features/activity-discovery/types";
import { calendarService, type CalendarService } from "../services/calendar.service";
import { eventsFromEntries, eventsFromOpenActivities, type CalendarEvent } from "./events";

export interface LoadedCalendar {
  events: CalendarEvent[];
  /** The moment the data was read: "today", "past" and "in 3 days" are all relative to it. */
  now: Date;
}

/** At most this many pages (12 each) of open activities are read: the catalog has no date range. */
const OPEN_PAGES = 5;

async function listOpenActivities(): Promise<DiscoverySummary[]> {
  const all: DiscoverySummary[] = [];
  for (let page = 1; page <= OPEN_PAGES; page += 1) {
    const { items, hasMore } = await listActivities({ registrationStatus: ["open"] }, undefined, page);
    all.push(...items);
    if (!hasMore) break;
  }
  return all;
}

/**
 * Registered and followed activities (calendar API) plus activities open for registration
 * (catalog). If only the open list fails, the calendar still shows what the student joined.
 */
export async function loadCalendarEvents(
  service: Pick<CalendarService, "getCalendar"> = calendarService,
  loadOpen: () => Promise<DiscoverySummary[]> = listOpenActivities,
): Promise<LoadedCalendar> {
  const now = new Date();
  const [calendar, open] = await Promise.all([service.getCalendar(), loadOpen().catch(() => [] as DiscoverySummary[])]);
  const mine = eventsFromEntries(calendar.entries, now);
  const known = new Set(mine.map((event) => event.activityId));
  const candidates = eventsFromOpenActivities(open, now).filter((event) => !known.has(event.activityId));
  return { events: [...mine, ...candidates], now };
}
