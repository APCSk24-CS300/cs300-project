import { HttpResponse, http } from "msw";
import { withAuth, type AuthContext } from "@/mocks/handlers/guards";
import type { OperationName } from "@/mocks/db/types";
import { calendarViewFixture, CALENDAR_ICS_FIXTURE } from "@/features/calendar/mocks/calendarFixtures";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl } from "@/mocks/utils/shape";

type CalendarOperation = Extract<OperationName, "getCalendar" | "exportCalendar">;

function waitForExport(signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const timer = setTimeout(() => {
      cleanup();
      resolve(true);
    }, process.env.NODE_ENV === "test" ? 5 : 350);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function guarded(
  operation: CalendarOperation,
  resolver: Parameters<typeof withAuth>[0],
) {
  return withAuth(async (info, context: AuthContext) => {
    if (context.db.failures.includes(`${operation}:network`)) {
      return HttpResponse.error();
    }
    if (context.db.failures.includes(operation)) {
      return fail(503, "SERVICE_UNAVAILABLE", "Calendar data is temporarily unavailable.");
    }
    if (operation === "exportCalendar" && !(await waitForExport(info.request.signal))) {
      return HttpResponse.error();
    }
    return resolver(info, context);
  }, { requireRole: "student" });
}

const getCalendar = guarded("getCalendar", async () => ok(calendarViewFixture));

const exportCalendar = guarded("exportCalendar", async () => new Response(CALENDAR_ICS_FIXTURE, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": 'attachment; filename="myHCMUS-calendar.ics"',
      "Content-Type": "text/calendar; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  }));

export const calendarHandlers = [
  http.get(apiUrl("/calendar"), getCalendar),
  http.get(apiUrl("/calendar/export"), exportCalendar),
];
