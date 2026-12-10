import { describe, expect, it } from "vitest";
import type { DetailSession } from "@/features/registrations/lib/activity-detail";
import { sessionIcs, sessionToCalendarEvent } from "@/features/registrations/lib/session-ics";

const session = (number: number, location: string | null = "Room B02, Linh Trung; Gate A"): DetailSession => ({
  id: String(100 + number),
  number,
  start: new Date("2026-12-15T07:00:00.000Z"),
  end: new Date("2026-12-15T09:00:00.000Z"),
  location,
  accessMode: "offline",
  accessLink: null,
  capacity: null,
  confirmedCount: 0,
  isFull: false,
});

const activity = (count: number) => ({
  id: "ACT 1",
  title: "Sinh hoạt công dân",
  category: "Community Service",
  sessions: Array.from({ length: count }, (_, i) => session(i + 1)),
  myRegistration: null,
});

describe("session .ics", () => {
  it("writes one VEVENT in Ho Chi Minh City time with escaped text and a link back", () => {
    const text = sessionIcs(activity(1), session(1), "https://myhcmus.example", new Date("2026-12-10T00:00:00Z"));
    expect(text.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(text).toContain("UID:ACT 1-101@myhcmus");
    expect(text).toContain("DTSTART;TZID=Asia/Ho_Chi_Minh:20261215T140000");
    expect(text).toContain("DTEND;TZID=Asia/Ho_Chi_Minh:20261215T160000");
    expect(text).toContain("SUMMARY:Sinh hoạt công dân");
    expect(text).toContain("LOCATION:Room B02\\, Linh Trung\\; Gate A");
    expect(text).toContain("URL:https://myhcmus.example/student/activities/ACT%201");
  });

  it("numbers a session of a multi-session activity and falls back to the online link for the place", () => {
    const event = sessionToCalendarEvent(activity(3), { ...session(2, null), accessLink: "https://meet.example/x" });
    expect(event).toMatchObject({ sessionIndex: 2, sessionCount: 3, location: "https://meet.example/x", allDay: false });
    expect(sessionIcs(activity(3), session(2))).toContain("SUMMARY:Sinh hoạt công dân (2/3)");
  });
});
