import { describe, expect, it } from "vitest";
import type { MyRegistration, ManagedActivity } from "@/features/registrations/types/registration";
import type { ActivityReport, RegistrationReport, TrainingScoreReport } from "@/features/admin-reports/types/admin-reports";
import {
  projectAdminActivities,
  projectAdminOverview,
  projectAdminRegistrations,
  projectAdminTrainingScores,
  projectManagerOverview,
  projectStudentOverview,
} from "./overview";

const localDate = (year: number, monthIndex: number, day: number, hour = 12) =>
  new Date(year, monthIndex, day, hour, 0, 0, 0);

const registration = (
  status: MyRegistration["status"],
  id: string,
  registeredAt: Date,
  activityStatus: MyRegistration["activityStatus"] = "published",
  startsAt: Date | null = localDate(2026, 4, 1),
): MyRegistration => ({
  id,
  activityId: id,
  activityTitle: id,
  activityStatus,
  status,
  attemptNumber: 1,
  registeredAt,
  confirmedAt: null,
  waitlistedAt: null,
  queuePosition: null,
  cancellationDeadline: null,
  canCancel: false,
  canLeaveWaitlist: false,
  sessions: startsAt === null ? [] : [{ id, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), location: null }],
});

const activity = (id: string, startsAt: Date | null, status: ManagedActivity["status"] = "published"): ManagedActivity => ({
  id,
  title: id,
  status,
  startsAt,
  capacity: 10,
  confirmedCount: 2,
  waitlistedCount: 3,
  cancelledCount: 1,
  waitlistEnabled: true,
  registrationOpensAt: localDate(2026, 0, 1),
  registrationClosesAt: localDate(2026, 11, 1),
});

describe("overview projections", () => {
  it("keeps student registration statuses distinct and filters status counts by registeredAt year", () => {
    const rows = [
      registration("confirmed", "prev-year", localDate(2025, 11, 31)),
      registration("confirmed", "cur-year", localDate(2026, 0, 1)),
      registration("waitlisted", "waitlisted", localDate(2026, 0, 15)),
      registration("pending_approval", "pending", localDate(2026, 1, 1)),
      registration("cancelled", "cancelled", localDate(2026, 2, 1)),
      registration("rejected", "rejected", localDate(2026, 3, 1)),
    ];
    expect(projectStudentOverview(rows, { kind: "year", year: 2026 }, localDate(2026, 3, 1))).toMatchObject({
      confirmed: 1,
      waitlisted: 1,
      pending: 1,
      cancelled: 1,
      rejected: 1,
    });
    expect(projectStudentOverview(rows, { kind: "all" }, localDate(2026, 3, 1)).confirmed).toBe(2);
    expect(projectStudentOverview([], { kind: "year", year: 2026 }, localDate(2026, 3, 1))).toEqual({
      confirmed: 0,
      waitlisted: 0,
      pending: 0,
      cancelled: 0,
      rejected: 0,
      upcoming: 0,
    });
  });

  it("counts each confirmed upcoming registration once and excludes non-confirmed, cancelled, past, empty-session, exact-now, and out-of-period sessions", () => {
    const now = localDate(2026, 3, 1, 12);
    const duplicated = registration("confirmed", "dup", localDate(2026, 0, 1), "published", localDate(2026, 5, 1));
    duplicated.sessions.push({ ...duplicated.sessions[0]!, id: "second" });

    const cancelledActivity = registration("confirmed", "cancelled-act", localDate(2026, 0, 1), "cancelled", localDate(2026, 5, 1));
    const cancelledReg = registration("cancelled", "cancelled-reg", localDate(2026, 0, 1), "published", localDate(2026, 5, 1));
    const waitlistedReg = registration("waitlisted", "waitlisted-reg", localDate(2026, 0, 1), "published", localDate(2026, 5, 1));
    const pendingReg = registration("pending_approval", "pending-reg", localDate(2026, 0, 1), "published", localDate(2026, 5, 1));
    const rejectedReg = registration("rejected", "rejected-reg", localDate(2026, 0, 1), "published", localDate(2026, 5, 1));
    const pastInSameYear = registration("confirmed", "past-same-year", localDate(2026, 0, 1), "published", localDate(2026, 0, 15));
    const exactNow = registration("confirmed", "exact-now", localDate(2026, 0, 1), "published", now);
    const noSessions = registration("confirmed", "no-sessions", localDate(2026, 0, 1), "published", null);
    const futureNextYear = registration("confirmed", "next-year", localDate(2026, 0, 1), "published", localDate(2027, 5, 1));

    const allRows = [
      duplicated,
      cancelledActivity,
      cancelledReg,
      waitlistedReg,
      pendingReg,
      rejectedReg,
      pastInSameYear,
      exactNow,
      noSessions,
      futureNextYear,
    ];
    expect(projectStudentOverview(allRows, { kind: "year", year: 2026 }, now).upcoming).toBe(1);
    expect(projectStudentOverview(allRows, { kind: "all" }, now).upcoming).toBe(2);
  });

  it("filters manager activity and upcoming totals by selected year, handles past activities and null dates", () => {
    const now = localDate(2026, 3, 1);
    const rows = [
      activity("future-2026", localDate(2026, 5, 1)),
      activity("past-2026", localDate(2026, 0, 15)),
      activity("other-year", localDate(2027, 5, 1)),
      activity("null", null),
    ];
    expect(projectManagerOverview(rows, { kind: "year", year: 2026 }, now)).toEqual({
      activities: 2,
      confirmed: 4,
      waitlisted: 6,
      cancelled: 2,
      upcoming: 1,
    });
    expect(projectManagerOverview(rows, { kind: "all" }, now)).toMatchObject({
      activities: 4,
      upcoming: 2,
    });
    expect(projectManagerOverview([], { kind: "year", year: 2026 }, now)).toEqual({
      activities: 0,
      confirmed: 0,
      waitlisted: 0,
      cancelled: 0,
      upcoming: 0,
    });
  });

  it("excludes cancelled manager activities from upcoming while retaining their registration totals", () => {
    expect(
      projectManagerOverview([activity("cancelled", localDate(2026, 5, 1), "cancelled")], { kind: "all" }, localDate(2026, 0, 1)),
    ).toEqual({
      activities: 1,
      confirmed: 2,
      waitlisted: 3,
      cancelled: 1,
      upcoming: 0,
    });
  });

  it("projects administrator report totals and preserves the reported average and returns null without scored students", () => {
    const activities: ActivityReport = {
      totals: { activities: 2, published: 1, completed: 1, cancelled: 0, registrationsConfirmed: 4, verifiedParticipations: 3 },
      byStatus: [],
      byCategory: [],
      byOrganization: [],
    };
    const registrations: RegistrationReport = { totals: { confirmed: 4, waitlisted: 2, cancelled: 1 }, weekly: [] };
    const zeroScores: TrainingScoreReport = {
      semesterId: null, totalStudents: 0, averageScore: null, distribution: [],
      coverage: { scored: 0, confirmedZero: 0, incomplete: 3, unavailable: 2, noRecords: 0, notAssessed: 0 },
    };
    const populatedScores: TrainingScoreReport = {
      semesterId: "20261", totalStudents: 12, averageScore: 78.5,
      distribution: [{ range: "65-79", studentCount: 12 }],
      coverage: { ...zeroScores.coverage, scored: 12 },
    };

    expect(projectAdminActivities(activities)).toEqual({ activities: 2, verified: 3 });
    expect(projectAdminRegistrations(registrations)).toEqual({ confirmed: 4, waitlisted: 2, cancelled: 1 });
    expect(projectAdminTrainingScores(zeroScores)).toEqual({ averageScore: null, totalStudents: 0 });
    expect(projectAdminTrainingScores({ ...zeroScores, averageScore: 0 })).toEqual({ averageScore: null, totalStudents: 0 });
    expect(projectAdminTrainingScores(populatedScores)).toEqual({ averageScore: 78.5, totalStudents: 12 });
    expect(projectAdminOverview(activities, registrations, zeroScores)).toMatchObject({
      activities: 2,
      verified: 3,
      confirmed: 4,
      waitlisted: 2,
      cancelled: 1,
      totalStudents: 0,
      averageScore: null,
    });
  });
});
