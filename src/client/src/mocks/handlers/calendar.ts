import { http } from "msw";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";
import { CALENDAR_ICS_FIXTURE } from "@/features/calendar/mocks/calendarFixtures";
import { apiUrl } from "@/mocks/utils/shape";

const exportCalendar = withFailureSwitch(
  "exportCalendar",
  withAuth(async () => new Response(CALENDAR_ICS_FIXTURE, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": 'attachment; filename="myHCMUS-calendar.ics"',
      "Content-Type": "text/calendar; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  }), { requireRole: "student" }),
);

export const calendarHandlers = [
  http.get(apiUrl("/calendar/export"), exportCalendar),
];
