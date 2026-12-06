import { describe, expect, it } from "vitest";
import { calendarEntryFixture, calendarViewFixture } from "../mocks/calendarFixtures";
import { mapCalendarEntry, mapCalendarView } from "./calendar.mapper";

describe("calendar mappers", () => {
  it("maps ISO schedule instants to domain dates and preserves status and conflict", () => {
    const mapped = mapCalendarEntry({
      ...calendarEntryFixture,
      status: "Confirmed",
      conflict: true,
    });

    expect(mapped.startsAt).toEqual(new Date("2026-12-10T03:00:00.000Z"));
    expect(mapped.endsAt).toEqual(new Date("2026-12-10T04:30:00.000Z"));
    expect(mapped.status).toBe("Confirmed");
    expect(mapped.conflict).toBe(true);
  });

  it("maps every entry while retaining the calendar timezone", () => {
    const view = mapCalendarView(calendarViewFixture);

    expect(view.timezone).toBe("Asia/Ho_Chi_Minh");
    expect(view.entries).toHaveLength(1);
    expect(view.entries[0]?.startsAt).toEqual(new Date("2026-12-10T03:00:00.000Z"));
  });
});
