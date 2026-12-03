import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/libs/api-client";
import {
  CALENDAR_ICS_FIXTURE,
  calendarJsonResponseFixture,
  calendarLoadStateFixtures,
} from "../mocks/calendarFixtures";
import { MockCalendarService } from "../mocks/calendar.mock";
import { RealCalendarService } from "./calendar.service";

vi.mock("@/libs/api-client", () => ({
  api: {
    get: vi.fn(),
    request: vi.fn(),
  },
}));

const getMock = vi.mocked(api.get);
const requestMock = vi.mocked(api.request);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("RealCalendarService", () => {
  it("requests GET /calendar and maps ISO instants to calendar domain dates", async () => {
    getMock.mockResolvedValueOnce(calendarJsonResponseFixture);

    const result = await new RealCalendarService().getCalendar();

    expect(getMock).toHaveBeenCalledWith("/calendar");
    expect(result.timezone).toBe("Asia/Ho_Chi_Minh");
    expect(result.entries[0]).toMatchObject({
      id: "registration-1-session-1",
      status: "Confirmed",
      entryType: "SelectedSession",
      startsAt: new Date("2026-12-10T03:00:00.000Z"),
      endsAt: new Date("2026-12-10T04:30:00.000Z"),
      conflict: false,
    });
  });

  it("propagates transport errors", async () => {
    const error = new Error("Calendar unavailable");
    getMock.mockRejectedValueOnce(error);
    await expect(new RealCalendarService().getCalendar()).rejects.toBe(error);
  });

  it("downloads the iCalendar blob and suppresses duplicate in-flight exports", async () => {
    const blob = new Blob(["BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"]);
    requestMock.mockResolvedValueOnce({
      data: blob,
      headers: new Headers({
        "Content-Disposition": 'attachment; filename="myHCMUS-calendar.ics"',
      }),
    });
    const service = new RealCalendarService();

    const [first, second] = await Promise.all([service.exportCalendar(), service.exportCalendar()]);

    expect(requestMock).toHaveBeenCalledOnce();
    expect(requestMock).toHaveBeenCalledWith("/calendar/export", "GET", { responseType: "blob" });
    expect(first).toMatchObject({
      blob,
      contentType: "text/calendar; charset=utf-8",
      fileName: "myHCMUS-calendar.ics",
    });
    expect(second).toBe(first);
  });

  it("keeps real and mock export files aligned with the OpenAPI download contract", async () => {
    requestMock.mockResolvedValueOnce({
      data: new Blob([CALENDAR_ICS_FIXTURE], { type: "text/calendar; charset=utf-8" }),
      headers: new Headers({
        "Content-Disposition": 'attachment; filename="myHCMUS-calendar.ics"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      }),
    });

    const real = await new RealCalendarService().exportCalendar();
    const mock = await new MockCalendarService(calendarJsonResponseFixture, 0).exportCalendar();

    expect(await real.blob.text()).toBe(await mock.blob.text());
    expect(await mock.blob.text()).toBe(CALENDAR_ICS_FIXTURE);
    expect(real.contentType).toBe("text/calendar; charset=utf-8");
    expect(mock.contentType).toBe(real.contentType);
    expect(real.fileName).toBe("myHCMUS-calendar.ics");
    expect(mock.fileName).toBe(real.fileName);
  });
});

describe("MockCalendarService", () => {
  it("maps the same JSON fixture to the same calendar model as the real service", async () => {
    getMock.mockResolvedValueOnce(calendarJsonResponseFixture);

    const real = await new RealCalendarService().getCalendar();
    const mock = await new MockCalendarService(calendarJsonResponseFixture, 0).getCalendar();

    expect(mock).toEqual(real);
  });

  it("propagates fixture errors", async () => {
    const mock = new MockCalendarService(calendarLoadStateFixtures.error.response, 0);

    await expect(mock.getCalendar()).rejects.toThrow("Calendar data is temporarily unavailable.");
  });

  it("aborts a pending mock request", async () => {
    const controller = new AbortController();
    const pending = new MockCalendarService(calendarJsonResponseFixture, 1000).getCalendar(controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
