import { describe, expect, it } from "vitest";
import { EMPTY_SESSION, emptyForm, toFormValues, toPayload } from "./activity-form";
import type { ManagerActivity } from "@/features/manager-activities/types/manager-activities";

const baseActivity: ManagerActivity = {
  activityId: "ACT-1",
  title: "Orientation",
  description: "Required campus orientation",
  descriptionDoc: null,
  files: [],
  inlineImages: [],
  status: "draft",
  organizationId: "ORG-1",
  categoryId: "CAT-1",
  topic: "neither",
  semesterId: "1",
  secondSemesterId: null,
  scoringSemesterId: "1",
  eligibility: { enrollmentYears: [2025], facultyIds: [] },
  registrationOpensAt: "2026-12-01T00:00:00.000Z",
  registrationClosesAt: "2026-12-10T00:00:00.000Z",
  cancellationDeadline: null,
  waitlistEnabled: false,
  capacity: 100,
  minAttendedSessions: 1,
  sessions: [
    {
      sessionId: "S1",
      startsAt: "2026-12-15T01:00:00.000Z",
      endsAt: "2026-12-15T03:00:00.000Z",
      accessMode: "offline",
      location: "Hall A",
      accessLink: null,
      capacity: null,
      mandatory: true,
    },
    {
      sessionId: "S2",
      startsAt: "2026-12-16T01:00:00.000Z",
      endsAt: "2026-12-16T03:00:00.000Z",
      accessMode: "online",
      location: null,
      accessLink: "https://meet.example.com/s2",
      capacity: null,
    },
  ],
  confirmedCount: 0,
  canManage: true,
  allowedTransitions: ["published", "cancelled"],
  version: 1,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
};

describe("activity-form mandatory sessions", () => {
  it("defaults new sessions to optional", () => {
    expect(EMPTY_SESSION.mandatory).toBe(false);
  });

  it("maps mandatory from activity sessions and preserves it in payloads", () => {
    const values = toFormValues(baseActivity);
    expect(values.sessions[0]?.mandatory).toBe(true);
    expect(values.sessions[1]?.mandatory).toBe(false);

    const payload = toPayload(values);
    expect(payload.sessions?.[0]?.mandatory).toBe(true);
    expect(payload.sessions?.[1]?.mandatory).toBe(false);
  });

  it("includes mandatory: false on newly added empty sessions", () => {
    const values = emptyForm("ORG-1");
    values.sessions.push({ ...EMPTY_SESSION, startsAt: "2026-12-20T08:00", endsAt: "2026-12-20T10:00", location: "Room 101" });
    const payload = toPayload(values);
    expect(payload.sessions?.[0]?.mandatory).toBe(false);
  });
});
