import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as discoveryService from "@/features/activity-discovery/service";
import type { DiscoverySummary } from "@/features/activity-discovery/types";
import type { CalendarEntry, CalendarView } from "../types";
import { loadCalendarEvents } from "./load-events";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

function entry(activityId: string): CalendarEntry {
  return {
    id: `${activityId}-e1`,
    activityId,
    activityTitle: `Calendar ${activityId}`,
    status: "Confirmed",
    entryType: "SelectedSession",
    startsAt: new Date("2026-12-10T02:00:00.000Z"),
    endsAt: new Date("2026-12-10T04:00:00.000Z"),
    location: "Room A",
    accessMode: "offline",
    accessLink: null,
    conflict: false,
  };
}

function discoveryItem(id: string): DiscoverySummary {
  return {
    id,
    title: `Discovery ${id}`,
    category: "Academic",
    organization: "FIT",
    startsAt: "2026-12-11T02:00:00.000Z",
    endsAt: "2026-12-11T04:00:00.000Z",
    location: "Campus",
    sessionCount: 1,
    capacity: 20,
    confirmedCount: 4,
    availableSeats: 16,
    waitlistEnabled: false,
    waitlistCount: 0,
    registrationOpensAt: "2026-12-01T00:00:00.000Z",
    registrationClosesAt: "2026-12-09T00:00:00.000Z",
    registrationState: "open",
    myRegistration: null,
    isFollowed: false,
    activityStatus: "published",
    semester: { id: 1, name: "2026-2027/1" },
    topic: "a",
    score: null,
  };
}

describe("loadCalendarEvents", () => {
  it("pages open activities up to OPEN_PAGES, stops when hasMore is false, and deduplicates against calendar entries", async () => {
    const calendar: CalendarView = { timezone: "Asia/Ho_Chi_Minh", entries: [entry("ACT-1")] };
    const getCalendar = vi.fn().mockResolvedValue(calendar);
    const listSpy = vi.spyOn(discoveryService, "listActivities")
      .mockResolvedValueOnce({ items: [discoveryItem("ACT-1"), discoveryItem("ACT-2")], hasMore: true })
      .mockResolvedValueOnce({ items: [discoveryItem("ACT-3")], hasMore: false });

    const loaded = await loadCalendarEvents({ getCalendar });
    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(listSpy).toHaveBeenNthCalledWith(1, { registrationStatus: ["open"] }, undefined, 1);
    expect(listSpy).toHaveBeenNthCalledWith(2, { registrationStatus: ["open"] }, undefined, 2);
    expect(loaded.events.map((e) => e.activityId)).toEqual(["ACT-1", "ACT-2", "ACT-3"]);
    expect(loaded.events.find((e) => e.activityId === "ACT-1")?.status).toBe("registered");
  });

  it("caps open-activity paging at 5 pages when hasMore stays true", async () => {
    const getCalendar = vi.fn().mockResolvedValue({ entries: [] });
    const listSpy = vi.spyOn(discoveryService, "listActivities").mockImplementation(async (_f, _s, page) => ({
      items: [discoveryItem(`P-${page}`)],
      hasMore: true,
    }));

    const loaded = await loadCalendarEvents({ getCalendar });
    expect(listSpy).toHaveBeenCalledTimes(5);
    expect(loaded.events.map((e) => e.activityId)).toEqual(["P-1", "P-2", "P-3", "P-4", "P-5"]);
  });

  it("still returns registered/followed calendar events if catalog loading fails", async () => {
    const getCalendar = vi.fn().mockResolvedValue({ entries: [entry("ACT-MINE")] });
    vi.spyOn(discoveryService, "listActivities").mockRejectedValue(new Error("catalog down"));

    const loaded = await loadCalendarEvents({ getCalendar });
    expect(loaded.events.map((e) => e.activityId)).toEqual(["ACT-MINE"]);
  });
});
