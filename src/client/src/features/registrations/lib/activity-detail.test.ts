import { describe, expect, it } from "vitest";
import { getRelativeTime } from "@/features/activity-discovery/lib/card-model";
import {
  canSubmit,
  closingSoonDays,
  decideRegistration,
  deriveDetailStatus,
  isBelowMinimum,
  mapsUrl,
  toActivityDetailModel,
  type ActivityDetailPageModel,
} from "@/features/registrations/lib/activity-detail";
import type { ActivityRegistrationDetail } from "@/features/registrations/types/registration";

const NOW = new Date("2026-12-10T03:00:00.000Z"); // 10:00 in Ho Chi Minh City
const at = (iso: string) => new Date(iso);
const DAY = 86_400_000;

function detail(over: Partial<ActivityRegistrationDetail> = {}): ActivityRegistrationDetail {
  const start = at("2026-12-20T07:00:00.000Z");
  const end = at("2026-12-20T09:00:00.000Z");
  return {
    id: "ACT-1",
    title: "Sinh hoạt công dân",
    category: "Leadership and Personal Development",
    organization: "Student Affairs Office",
    startsAt: start,
    endsAt: end,
    location: "Room B02",
    sessionCount: 1,
    capacity: 100,
    confirmedCount: 10,
    availableSeats: 90,
    waitlistEnabled: false,
    waitlistCount: 0,
    registrationOpensAt: at("2026-12-01T00:00:00.000Z"),
    registrationClosesAt: at("2026-12-18T07:00:00.000Z"),
    registrationState: "open",
    myRegistration: null,
    description: "Plain text",
    descriptionDoc: null,
    eligibilityNotes: null,
    eligibleFaculties: [],
    eligible: true,
    sessions: [{ id: "1", startsAt: start, endsAt: end, location: "Room B02", capacity: null, confirmedCount: 10, isFull: false, accessMode: "offline", accessLink: null }],
    hasSelectableSessions: false,
    minSessionsRequired: null,
    cancellationDeadline: null,
    waitlistAvailable: false,
    activityStatus: "published",
    semester: { id: 1, name: "Q12026", startsAt: at("2026-09-01T00:00:00Z"), endsAt: at("2027-01-31T00:00:00Z") },
    isFollowed: false,
    ...over,
  };
}

const model = (over: Partial<ActivityRegistrationDetail> = {}) => toActivityDetailModel(detail(over));
const student = { isStudent: true };

describe("toActivityDetailModel", () => {
  it("maps the detail response, formatting the semester code and falling back from the document to the text", () => {
    const m = model();
    expect(m.organizer).toBe("Student Affairs Office");
    expect(m.semesters).toEqual([expect.stringMatching(/Q1.*2026/)]);
    expect(m.description).toEqual({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Plain text" }] }] });
    expect(m.placesLeft).toBe(90);
    expect(m.canFollow).toBe(true);
  });

  it("keeps null capacity (no seat limit) and null dates with no sessions", () => {
    const m = model({ capacity: null, availableSeats: null, startsAt: null, endsAt: null, sessions: [], sessionCount: 0 });
    expect(m.capacity).toBeNull();
    expect(m.placesLeft).toBeNull();
    expect(m.start).toBeNull();
    expect(m.end).toBeNull();
    expect(m.sessions).toEqual([]);
    expect(m.hasSelectableSessions).toBe(false);
  });

  it("UI-009: marks a program without semester 3 only when the server says so and the student is ineligible", () => {
    const blocked = model({ eligible: false, ineligibleReason: "TERM_NOT_IN_PROGRAM" });
    expect(blocked.termNotInProgram).toBe(true);
    expect(decideRegistration(blocked, NOW, student).kind).toBe("ineligible");
    expect(model({ eligible: false }).termNotInProgram).toBe(false);
    expect(model({ eligible: true, ineligibleReason: "TERM_NOT_IN_PROGRAM" }).termNotInProgram).toBe(false);
  });

  it("treats eligible null as unknown and isFollowed null as a non-student (no Follow)", () => {
    const m = model({ eligible: null, isFollowed: null });
    expect(m.eligible).toBeNull();
    expect(m.canFollow).toBe(false);
    expect(decideRegistration(m, NOW, student).kind).toBe("register");
  });

  it("hides a blank description, drops a non-https session link and orders sessions", () => {
    const later = { id: "2", startsAt: at("2026-12-22T07:00:00Z"), endsAt: at("2026-12-22T09:00:00Z"), location: " ", capacity: 5, confirmedCount: 5, isFull: true, accessMode: "online" as const, accessLink: "http://insecure.example" };
    const m = model({ description: "  ", descriptionDoc: { type: "doc", content: [{ type: "paragraph" }] }, sessions: [later, detail().sessions[0]!] });
    expect(m.description).toBeNull();
    expect(m.sessions.map((s) => [s.id, s.number])).toEqual([["1", 1], ["2", 2]]);
    expect(m.sessions[1]!.location).toBeNull();
    expect(m.sessions[1]!.accessLink).toBeNull();
    expect(m.hasSelectableSessions).toBe(true);
  });
});

describe("deriveDetailStatus (cancelled > past > own registration > upcoming > full > closed > few > open)", () => {
  const cases: [string, Partial<ActivityRegistrationDetail>, string][] = [
    ["open", {}, "open"],
    ["few: at most max(3, 10%) left", { availableSeats: 3 }, "few"],
    ["few uses 10% of a large capacity", { capacity: 200, availableSeats: 20 }, "few"],
    ["never few without a limit", { capacity: null, availableSeats: null }, "open"],
    ["full", { registrationState: "full", availableSeats: 0 }, "full"],
    ["closed", { registrationState: "closed" }, "closed"],
    ["upcoming", { registrationState: "upcoming" }, "upcoming"],
    ["registered", { myRegistration: { id: "r", status: "confirmed", queuePosition: null } }, "registered"],
    ["waitlisted", { registrationState: "full", myRegistration: { id: "r", status: "waitlisted", queuePosition: 2 } }, "waitlisted"],
    ["pending approval", { myRegistration: { id: "r", status: "pending_approval", queuePosition: null } }, "pending_approval"],
    ["past by date beats a registration", { startsAt: at("2026-12-01T00:00:00Z"), endsAt: at("2026-12-01T02:00:00Z"), myRegistration: { id: "r", status: "confirmed", queuePosition: null } }, "past"],
    ["completed is past", { activityStatus: "completed" }, "past"],
    ["cancelled beats everything", { activityStatus: "cancelled", registrationState: "closed", myRegistration: { id: "r", status: "confirmed", queuePosition: null } }, "cancelled"],
  ];
  for (const [name, over, expected] of cases) {
    it(name, () => expect(deriveDetailStatus(model(over), NOW)).toBe(expected));
  }
});

describe("decideRegistration follows the server's registerLocked order", () => {
  const decide = (over: Partial<ActivityRegistrationDetail>, viewer = student) => decideRegistration(model(over), NOW, viewer);

  it("offers nothing to non-students or on a cancelled activity", () => {
    expect(decide({}, { isStudent: false }).kind).toBe("none");
    expect(decide({ activityStatus: "cancelled", registrationState: "closed" }).kind).toBe("none");
  });

  it("shows the student's own entry first", () => {
    expect(decide({ registrationState: "closed", myRegistration: { id: "r", status: "waitlisted", queuePosition: 3 } })).toEqual({ kind: "mine", status: "waitlisted", queuePosition: 3 });
  });

  it("checks the window before eligibility, and eligibility before capacity", () => {
    expect(decide({ registrationState: "closed", eligible: false }).kind).toBe("closed");
    expect(decide({ registrationState: "upcoming", eligible: false }).kind).toBe("upcoming");
    expect(decide({ registrationState: "full", eligible: false, waitlistAvailable: true }).kind).toBe("ineligible");
  });

  it("offers the waiting list only when the server says it is available", () => {
    expect(decide({ registrationState: "full", waitlistAvailable: true }).kind).toBe("waitlist");
    expect(decide({ registrationState: "full", waitlistAvailable: false }).kind).toBe("full");
  });

  it("asks for sessions on a multi-session activity, and an ended activity offers nothing", () => {
    const two = detail().sessions.concat({ ...detail().sessions[0]!, id: "2" });
    expect(decide({ sessions: two })).toEqual({ kind: "register", chooseSessions: true });
    expect(decide({ activityStatus: "completed" }).kind).toBe("ended");
  });

  it("can submit only with a session chosen when sessions are required (SESSION_REQUIRED)", () => {
    expect(canSubmit({ kind: "register", chooseSessions: true }, 0)).toBe(false);
    expect(canSubmit({ kind: "register", chooseSessions: true }, 1)).toBe(true);
    expect(canSubmit({ kind: "register", chooseSessions: false }, 0)).toBe(true);
    expect(canSubmit({ kind: "waitlist" }, 0)).toBe(true);
    expect(canSubmit({ kind: "full" }, 0)).toBe(false);
  });

  it("warns below the minimum without blocking (UC-10 A12, BR-REG-21)", () => {
    const m: Pick<ActivityDetailPageModel, "hasSelectableSessions" | "minSessionsRequired"> = { hasSelectableSessions: true, minSessionsRequired: 2 };
    expect(isBelowMinimum(m, 0)).toBe(false);
    expect(isBelowMinimum(m, 1)).toBe(true);
    expect(isBelowMinimum(m, 2)).toBe(false);
  });
});

describe("closing soon and relative times (Ho Chi Minh City days)", () => {
  it("shows 'closes in N days' only while open and within three days", () => {
    expect(closingSoonDays(model({ registrationClosesAt: new Date(NOW.getTime() + 2 * DAY) }), NOW)).toBe(2);
    expect(closingSoonDays(model({ registrationClosesAt: new Date(NOW.getTime() + 5 * DAY) }), NOW)).toBeNull();
    expect(closingSoonDays(model({ registrationClosesAt: new Date(NOW.getTime() + 3_600_000) }), NOW)).toBe(0);
    expect(closingSoonDays(model({ registrationState: "full", registrationClosesAt: new Date(NOW.getTime() + DAY) }), NOW)).toBeNull();
  });

  it("getRelativeTime: today, tomorrow, in N days, ongoing, ended, and nothing without a date", () => {
    const span = (startMs: number, hours = 2) => ({ start: new Date(NOW.getTime() + startMs), end: new Date(NOW.getTime() + startMs + hours * 3_600_000) });
    expect(getRelativeTime(span(3_600_000), NOW)).toMatchObject({ key: "today" });
    expect(getRelativeTime(span(DAY), NOW)).toMatchObject({ key: "tomorrow" });
    expect(getRelativeTime(span(8 * DAY), NOW)).toMatchObject({ key: "inDays", days: 8, tone: "normal" });
    expect(getRelativeTime(span(3 * DAY), NOW)).toMatchObject({ key: "inDays", days: 3, tone: "soon" });
    expect(getRelativeTime(span(-2 * DAY, 72), NOW)).toMatchObject({ key: "ongoing" });
    expect(getRelativeTime(span(-2 * DAY), NOW)).toMatchObject({ key: "ended" });
    expect(getRelativeTime({ start: null, end: null }, NOW)).toBeNull();
    // 23:30 tonight in Ho Chi Minh City (16:30 UTC) is still "today", although it is a different hour count from midnight UTC.
    expect(getRelativeTime({ start: at("2026-12-10T16:30:00Z"), end: at("2026-12-10T16:45:00Z") }, NOW)).toMatchObject({ key: "today" });
  });

  it("builds a maps search from encoded text", () => {
    expect(mapsUrl("Room B02, Linh Trung & Co")).toBe("https://www.google.com/maps/search/?api=1&query=Room%20B02%2C%20Linh%20Trung%20%26%20Co");
  });
});
