import { describe, expect, it } from "vitest";
import type { CalendarEntry } from "../types";
import { addDays, addMonths, buildMonthGrid, dayKeyOf, hhmm, isDayKey, startOfWeek, visibleRange } from "./dates";
import { deriveEventStatus } from "./event-status";
import { countByStatus, eventsFromEntries, groupEventsByDay, isAllDay, isSpan, upNext, type CalendarEvent } from "./events";
import { generateIcs } from "./ics";
import { layoutWeekSpans } from "./spans";

const now = new Date("2026-12-07T03:00:00.000Z"); // 10:00 in Ho Chi Minh City

describe("buildMonthGrid", () => {
  it("starts on a Monday and covers the whole month (December 2026: 5 rows)", () => {
    const grid = buildMonthGrid(2026, 12);
    expect(grid).toHaveLength(5);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(grid[0]![0]!.key).toBe("2026-11-30");
    expect(grid[0]![0]!.inMonth).toBe(false);
    expect(grid[0]![1]!).toEqual({ key: "2026-12-01", inMonth: true });
    expect(grid[4]![6]!.key).toBe("2027-01-03");
    expect(grid.flat().filter((day) => day.inMonth)).toHaveLength(31);
  });

  it("uses 6 rows when the month needs them (August 2026 starts on a Saturday)", () => {
    const grid = buildMonthGrid(2026, 8);
    expect(grid).toHaveLength(6);
    expect(grid[0]![5]!).toEqual({ key: "2026-08-01", inMonth: true });
    expect(grid[5]![0]!.key).toBe("2026-08-31");
  });

  it("never gives fewer than 5 rows (February 2027 starts on a Monday and has 28 days)", () => {
    const grid = buildMonthGrid(2027, 2);
    expect(grid).toHaveLength(5);
    expect(grid[0]![0]).toEqual({ key: "2027-02-01", inMonth: true });
    expect(grid[4]![0]!.inMonth).toBe(false);
  });

  it("handles the year boundary and leap years", () => {
    expect(buildMonthGrid(2027, 1)[0]![0]!.key).toBe("2026-12-28");
    expect(buildMonthGrid(2028, 2).flat().filter((day) => day.inMonth)).toHaveLength(29);
  });

  it("reports the first and last visible day", () => {
    expect(visibleRange(2026, 12)).toEqual({ from: "2026-11-30", to: "2027-01-03" });
  });
});

describe("day keys in Ho Chi Minh time", () => {
  it("puts 18:00 UTC on the next local day", () => {
    expect(dayKeyOf(new Date("2026-12-07T18:00:00.000Z"))).toBe("2026-12-08");
    expect(dayKeyOf(new Date("2026-12-07T16:59:00.000Z"))).toBe("2026-12-07");
    expect(hhmm(new Date("2026-12-07T18:30:00.000Z"))).toBe("01:30");
  });

  it("moves by days, months and weeks", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(startOfWeek("2026-12-13")).toBe("2026-12-07"); // a Sunday belongs to the week of its Monday
    expect(isDayKey("2026-02-30")).toBe(false);
    expect(isDayKey("2026-12-07")).toBe(true);
  });
});

describe("deriveEventStatus", () => {
  const base = { end: new Date("2026-12-10T03:00:00.000Z"), now, registration: null, followed: false, registrationOpen: false } as const;

  it("is past once the event has ended, whatever else is true", () => {
    expect(deriveEventStatus({ ...base, end: new Date("2026-12-07T02:59:59.000Z"), registration: "confirmed", followed: true, registrationOpen: true })).toBe("past");
  });

  it("is registered for a confirmed or pending registration, ahead of following and open", () => {
    expect(deriveEventStatus({ ...base, registration: "confirmed", followed: true, registrationOpen: true })).toBe("registered");
    expect(deriveEventStatus({ ...base, registration: "pending" })).toBe("registered");
  });

  it("does not treat a cancelled or rejected registration as registered", () => {
    expect(deriveEventStatus({ ...base, registration: "cancelled" })).toBeNull();
    expect(deriveEventStatus({ ...base, registration: "rejected", registrationOpen: true })).toBe("open");
    expect(deriveEventStatus({ ...base, registration: "cancelled", followed: true })).toBe("following");
  });

  it("is following, then open, and hidden when registration is closed", () => {
    expect(deriveEventStatus({ ...base, followed: true, registrationOpen: true })).toBe("following");
    expect(deriveEventStatus({ ...base, registrationOpen: true })).toBe("open");
    expect(deriveEventStatus(base)).toBeNull();
  });

  it("treats an event that ends at this very moment as not yet past", () => {
    expect(deriveEventStatus({ ...base, end: now, registrationOpen: true })).toBe("open");
  });
});

function entry(id: string, activityId: string, startsAt: string, endsAt: string, status: CalendarEntry["status"] = "Confirmed"): CalendarEntry {
  return {
    id, activityId, activityTitle: `Activity ${activityId}`, status, entryType: "SelectedSession",
    startsAt: new Date(startsAt), endsAt: new Date(endsAt), location: "Room 1", accessMode: null, accessLink: null, conflict: false,
  };
}

describe("eventsFromEntries", () => {
  it("makes one event per session and numbers the sessions of a multi-session activity", () => {
    const events = eventsFromEntries([
      entry("b", "A1", "2026-12-12T03:00:00.000Z", "2026-12-12T04:00:00.000Z"),
      entry("a", "A1", "2026-12-10T03:00:00.000Z", "2026-12-10T04:00:00.000Z"),
      entry("c", "A2", "2026-12-11T03:00:00.000Z", "2026-12-11T04:00:00.000Z", "Followed"),
    ], now);
    expect(events.map((event) => event.title)).toEqual(["Activity A1", "Activity A1", "Activity A2"]);
    expect(events.map((event) => event.sessionIndex)).toEqual([2, 1, undefined]);
    expect(events.map((event) => event.sessionCount)).toEqual([2, 2, undefined]);
    expect(events.map((event) => event.status)).toEqual(["registered", "registered", "following"]);
  });

  it("marks a waiting-list entry as registered and waitlisted, and an ended one as past", () => {
    const [waiting, over] = eventsFromEntries([
      entry("w", "A1", "2026-12-10T03:00:00.000Z", "2026-12-10T04:00:00.000Z", "Waitlisted"),
      entry("o", "A2", "2026-12-01T03:00:00.000Z", "2026-12-01T04:00:00.000Z"),
    ], now);
    expect(waiting).toMatchObject({ status: "registered", waitlisted: true });
    expect(over!.status).toBe("past");
  });
});

function event(id: string, start: string, end: string, status: CalendarEvent["status"] = "registered"): CalendarEvent {
  return { id, activityId: id, title: id, start: new Date(start), end: new Date(end), allDay: false, location: null, category: null, status, placesLeft: null, waitlisted: false, registrationUrl: `/student/activities/${id}` };
}

describe("groupEventsByDay", () => {
  it("groups by local day and sorts each day by start time", () => {
    const days = groupEventsByDay([
      event("late", "2026-12-10T08:00:00.000Z", "2026-12-10T09:00:00.000Z"),
      event("early", "2026-12-10T01:00:00.000Z", "2026-12-10T02:00:00.000Z"),
      event("next", "2026-12-10T18:00:00.000Z", "2026-12-10T19:00:00.000Z"),
    ]);
    expect(days.get("2026-12-10")!.map((e) => e.id)).toEqual(["early", "late"]);
    expect(days.get("2026-12-11")!.map((e) => e.id)).toEqual(["next"]);
  });

  it("shows an event that spans midnight on each day it touches, but not the day it ends at 00:00", () => {
    const days = groupEventsByDay([
      event("span", "2026-12-10T15:00:00.000Z", "2026-12-11T03:00:00.000Z"),
      event("edge", "2026-12-10T10:00:00.000Z", "2026-12-10T17:00:00.000Z"),
    ]);
    expect([...days.keys()].sort()).toEqual(["2026-12-10", "2026-12-11"]);
    expect(days.get("2026-12-11")!.map((e) => e.id)).toEqual(["span"]);
  });
});

describe("upNext and counts", () => {
  const list = [
    event("open", "2026-12-08T01:00:00.000Z", "2026-12-08T02:00:00.000Z", "open"),
    event("b", "2026-12-12T01:00:00.000Z", "2026-12-12T02:00:00.000Z"),
    event("a", "2026-12-09T01:00:00.000Z", "2026-12-09T02:00:00.000Z", "following"),
    event("gone", "2026-12-01T01:00:00.000Z", "2026-12-01T02:00:00.000Z", "past"),
    event("c", "2026-12-20T01:00:00.000Z", "2026-12-20T02:00:00.000Z"),
    event("d", "2026-12-21T01:00:00.000Z", "2026-12-21T02:00:00.000Z"),
  ];

  it("takes the next three registered or followed events, soonest first", () => {
    expect(upNext(list, now).map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("counts events per status", () => {
    expect(countByStatus(list)).toEqual({ registered: 3, following: 1, open: 1, past: 1 });
  });
});

describe("generateIcs", () => {
  const ics = generateIcs(
    [{ ...event("e1", "2026-12-10T02:00:00.000Z", "2026-12-10T04:30:00.000Z"), title: "Nghiên cứu khoa học; Room, 1", location: "Hall A\nFloor 2" }],
    { origin: "https://myhcmus.example", now },
  );

  it("is a CRLF calendar with one event in Asia/Ho_Chi_Minh", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("UID:e1@myhcmus");
    expect(ics).toContain("DTSTAMP:20261207T030000Z");
    expect(ics).toContain("DTSTART;TZID=Asia/Ho_Chi_Minh:20261210T090000");
    expect(ics).toContain("DTEND;TZID=Asia/Ho_Chi_Minh:20261210T113000");
    expect(ics).toContain("URL:https://myhcmus.example/student/activities/e1");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it("escapes text and keeps Vietnamese titles unchanged", () => {
    expect(ics).toContain("SUMMARY:Nghiên cứu khoa học\\; Room\\, 1");
    expect(ics).toContain("LOCATION:Hall A\\nFloor 2");
  });

  it("folds long lines to at most 75 octets", () => {
    const long = generateIcs([{ ...event("e2", "2026-12-10T02:00:00.000Z", "2026-12-10T03:00:00.000Z"), title: "Hoạt động ".repeat(20) }], { now });
    const encoder = new TextEncoder();
    expect(long.split("\r\n").every((line) => encoder.encode(line).length <= 75)).toBe(true);
    expect(long.replace(/\r\n /g, "")).toContain(`SUMMARY:${"Hoạt động ".repeat(20)}`);
  });

  it("is a valid empty calendar with no events", () => {
    const empty = generateIcs([], { now });
    expect(empty).not.toContain("BEGIN:VEVENT");
    expect(empty).toContain("END:VCALENDAR");
  });
});

describe("multi-day events and sessions", () => {
  // Week of Monday 7 to Sunday 13 December 2026.
  const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
  const span = (id: string, from: string, to: string) => event(id, `${from}T01:00:00.000Z`, `${to}T10:00:00.000Z`);

  it("is a span only for one continuous multi-day event, never for separate sessions", () => {
    expect(isSpan(span("a", "2026-12-10", "2026-12-12"))).toBe(true);
    expect(isSpan(event("one", "2026-12-10T01:00:00.000Z", "2026-12-10T03:00:00.000Z"))).toBe(false);
    expect(isSpan({ ...span("s", "2026-12-10", "2026-12-12"), sessionIndex: 1, sessionCount: 3 })).toBe(false);
    // ends at midnight: still one day
    expect(isSpan(event("edge", "2026-12-10T10:00:00.000Z", "2026-12-10T17:00:00.000Z"))).toBe(false);
  });

  it("finds an all-day event", () => {
    expect(isAllDay(new Date("2026-12-09T17:00:00.000Z"), new Date("2026-12-10T16:59:00.000Z"))).toBe(true);
    expect(isAllDay(new Date("2026-12-10T02:00:00.000Z"), new Date("2026-12-10T03:00:00.000Z"))).toBe(false);
  });

  it("cuts a span at the week edges with its continuation flags", () => {
    const monday = layoutWeekSpans(week, [span("a", "2026-12-04", "2026-12-09")]); // Fri 4 to Wed 9
    expect(monday.segments[0]).toMatchObject({ startCol: 1, endCol: 3, continuesBefore: true, continuesAfter: false, lane: 1 });
    const next = layoutWeekSpans(week, [span("b", "2026-12-12", "2026-12-16")]); // Sat 12 to Wed 16
    expect(next.segments[0]).toMatchObject({ startCol: 6, endCol: 7, continuesBefore: false, continuesAfter: true });
    expect(layoutWeekSpans(week, [span("c", "2026-12-20", "2026-12-22")]).segments).toHaveLength(0);
  });

  it("stacks overlapping bars in lanes, longer first, and reuses a lane once it is free", () => {
    const result = layoutWeekSpans(week, [
      span("short", "2026-12-07", "2026-12-08"),
      span("long", "2026-12-07", "2026-12-11"),
      span("after", "2026-12-10", "2026-12-12"),
      span("mid", "2026-12-09", "2026-12-10"),
    ]);
    const lane = (id: string) => result.segments.find((s) => s.event.id === id)!.lane;
    expect(lane("long")).toBe(1);
    expect(lane("short")).toBe(2);
    expect(lane("mid")).toBe(2); // Wed to Thu: lane 2 ended Tue
    expect(lane("after")).toBe(3); // Thu to Sat: lane 1 runs to Fri, lane 2 to Thu
    expect(result.lanes).toBe(3);
    expect(result.reserve).toBe(3 * 27);
  });
});
