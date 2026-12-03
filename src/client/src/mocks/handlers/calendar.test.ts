import { beforeEach, describe, expect, it } from "vitest";
import { CALENDAR_ICS_FIXTURE, calendarExportFailureFixture } from "@/features/calendar/mocks/calendarFixtures";
import { resetMockDb, setMockFailures } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { readDb } from "@/mocks/db/store";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((user) => user.email === email)!).token;
const studentToken = () => tokenFor("student1@example.invalid");

function exportCalendar(token?: string) {
  return fetch(`${BASE}/calendar/export`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

beforeEach(() => {
  resetMockDb();
  setMockFailures([]);
});

describe("GET /calendar/export mock handler", () => {
  it("returns calendar bytes and contract download headers to students", async () => {
    const response = await exportCalendar(studentToken());

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="myHCMUS-calendar.ics"');
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe(CALENDAR_ICS_FIXTURE);
  });

  it("denies unauthenticated and non-student requests", async () => {
    expect((await exportCalendar()).status).toBe(401);
    expect((await exportCalendar(tokenFor("manager1@example.invalid"))).status).toBe(403);
  });

  it("returns the configured export failure envelope without file bytes", async () => {
    setMockFailures(["exportCalendar"]);

    const response = await exportCalendar(studentToken());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(calendarExportFailureFixture);
  });
});
