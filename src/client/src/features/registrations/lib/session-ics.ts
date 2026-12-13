import { downloadIcs } from "@/features/calendar/lib/download-ics";
import type { CalendarEvent } from "@/features/calendar/lib/events";
import { generateIcs } from "@/features/calendar/lib/ics";
import type { ActivityDetailPageModel, DetailSession } from "@/features/registrations/lib/activity-detail";

/** One session as a calendar event, so the existing .ics writer (Asia/Ho_Chi_Minh, RFC 5545 escaping and folding) can export it. */
export function sessionToCalendarEvent(activity: Pick<ActivityDetailPageModel, "id" | "title" | "category" | "sessions" | "myRegistration">, session: DetailSession): CalendarEvent {
  const count = activity.sessions.length;
  return {
    id: `${activity.id}-${session.id}`,
    activityId: activity.id,
    title: activity.title,
    start: session.start,
    end: session.end,
    allDay: false,
    ...(count > 1 ? { sessionIndex: session.number, sessionCount: count } : {}),
    location: session.location ?? session.accessLink,
    category: activity.category || null,
    status: activity.myRegistration ? "registered" : "open",
    placesLeft: null,
    waitlisted: activity.myRegistration?.status === "waitlisted",
    registrationUrl: `/student/activities/${encodeURIComponent(activity.id)}`,
  };
}

export function sessionIcs(activity: Parameters<typeof sessionToCalendarEvent>[0], session: DetailSession, origin = "", now = new Date()): string {
  return generateIcs([sessionToCalendarEvent(activity, session)], { origin, now });
}

/** Offers the session as a .ics download, named after the activity id and session number. */
export function downloadSessionIcs(activity: Parameters<typeof sessionToCalendarEvent>[0], session: DetailSession): void {
  const safe = activity.id.replace(/[^A-Za-z0-9_-]+/g, "-");
  downloadIcs([sessionToCalendarEvent(activity, session)], `${safe}-session-${session.number}.ics`);
}
