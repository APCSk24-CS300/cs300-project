import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import {
  CALENDAR_ICS_FIXTURE,
  calendarExportFailureFixture,
  calendarJsonResponseFixture,
} from "@/features/calendar/mocks/calendarFixtures";
import { setMockFailures } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { readDb } from "@/mocks/db/store";
import { RealCalendarService } from "@/features/calendar/services/calendar.service";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((user) => user.email === email)!).token;
const studentToken = () => tokenFor("student1@example.invalid");

function exportCalendar(token?: string) {
  return fetch(`${BASE}/calendar/export`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

function getCalendar(token?: string) {
  return fetch(`${BASE}/calendar`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

beforeEach(() => {
  setMockFailures([]);
  setTokenProvider(null);
});

afterEach(() => {
  setTokenProvider(null);
});

describe("Calendar MSW handlers", () => {
  it("serves the OpenAPI calendar envelope to students", async () => {
    const response = await getCalendar(studentToken());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(calendarJsonResponseFixture);
  });

  it("denies unauthenticated and non-student calendar reads", async () => {
    expect((await getCalendar()).status).toBe(401);
    expect((await getCalendar(tokenFor("manager1@example.invalid"))).status).toBe(403);
  });

  it("returns the documented 503 error envelope for unavailable calendar data", async () => {
    setMockFailures(["getCalendar"]);

    const response = await getCalendar(studentToken());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual(calendarExportFailureFixture);
  });

  it("returns calendar bytes and contract download headers to students", async () => {
    const response = await exportCalendar(studentToken());

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="myHCMUS-calendar.ics"');
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await response.text()).toBe(CALENDAR_ICS_FIXTURE);
  });

  it("denies unauthenticated and non-student requests", async () => {
    expect((await exportCalendar()).status).toBe(401);
    expect((await exportCalendar(tokenFor("manager1@example.invalid"))).status).toBe(403);
  });

  it("returns the documented 503 error envelope without file bytes", async () => {
    setMockFailures(["exportCalendar"]);

    const response = await exportCalendar(studentToken());

    expect(response.status).toBe(503);
    expect(response.headers.get("Content-Disposition")).toBeNull();
    expect(await response.json()).toEqual(calendarExportFailureFixture);
  });

  it("uses the shared API client and MSW handlers for calendar reads and exports", async () => {
    const token = studentToken();
    setTokenProvider(() => token);
    const service = new RealCalendarService();

    const calendar = await service.getCalendar();
    const file = await service.exportCalendar();

    expect(calendar.entries).toHaveLength(1);
    expect(calendar.entries[0].id).toBe("registration-1-session-1");
    expect(await file.blob.text()).toBe(CALENDAR_ICS_FIXTURE);
    expect(file.fileName).toBe("myHCMUS-calendar.ics");
  });

  it("aborts the mock export delay when the shared request is cancelled", async () => {
    setTokenProvider(studentToken);
    const controller = new AbortController();
    const pending = new RealCalendarService().exportCalendar(controller.signal);

    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
