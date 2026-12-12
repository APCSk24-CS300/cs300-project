import { describe, expect, it } from "vitest";
import type { MyRegistration, ManagedActivity } from "@/features/registrations/types/registration";
import type { ActivityReport, RegistrationReport, TrainingScoreReport } from "@/features/admin-reports/types/admin-reports";
import { projectAdminOverview, projectManagerOverview, projectStudentOverview } from "./overview";

const registration = (status: MyRegistration["status"], id: string, registeredAt: Date, activityStatus: MyRegistration["activityStatus"] = "published", startsAt = new Date("2026-05-01T10:00:00Z")): MyRegistration => ({
  id, activityId: id, activityTitle: id, activityStatus, status, attemptNumber: 1, registeredAt,
  confirmedAt: null, waitlistedAt: null, queuePosition: null, cancellationDeadline: null, canCancel: false, canLeaveWaitlist: false,
  sessions: [{ id, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), location: null }],
});

const activity = (id: string, startsAt: Date | null, status: ManagedActivity["status"] = "published"): ManagedActivity => ({
  id, title: id, status, startsAt, capacity: 10, confirmedCount: 2, waitlistedCount: 3, cancelledCount: 1,
  waitlistEnabled: true, registrationOpensAt: new Date("2026-01-01"), registrationClosesAt: new Date("2026-12-01"),
});

describe("overview projections", () => {
  it("keeps student registration statuses distinct and uses registration date for year membership", () => {
    const rows = [
      registration("confirmed", "confirmed", new Date("2025-12-31")),
      registration("waitlisted", "waitlisted", new Date("2026-01-01")),
      registration("pending_approval", "pending", new Date("2026-01-01")),
      registration("cancelled", "cancelled", new Date("2026-01-01")),
      registration("rejected", "rejected", new Date("2026-01-01")),
    ];
    expect(projectStudentOverview(rows, { kind: "year", year: 2026 }, new Date("2026-04-01"))).toMatchObject({ confirmed: 0, waitlisted: 1, pending: 1, cancelled: 1, rejected: 1 });
  });

  it("counts each confirmed upcoming registration once and excludes cancelled activities and old sessions", () => {
    const duplicated = registration("confirmed", "dup", new Date("2026-01-01"), "published", new Date("2026-06-01"));
    duplicated.sessions.push({ ...duplicated.sessions[0]!, id: "second" });
    const cancelled = registration("confirmed", "cancelled", new Date("2026-01-01"), "cancelled", new Date("2026-06-01"));
    const lastYear = registration("confirmed", "last-year", new Date("2026-01-01"), "published", new Date("2025-12-31"));
    expect(projectStudentOverview([duplicated, cancelled, lastYear], { kind: "year", year: 2026 }, new Date("2026-01-01")).upcoming).toBe(1);
  });

  it("filters manager activity and upcoming totals by selected year, ignoring null dates", () => {
    const rows = [activity("selected", new Date("2026-06-01")), activity("other-year", new Date("2027-06-01")), activity("null", null)];
    expect(projectManagerOverview(rows, { kind: "year", year: 2026 }, new Date("2026-01-01"))).toMatchObject({ activities: 1, upcoming: 1, confirmed: 2, waitlisted: 3, cancelled: 1 });
    expect(projectManagerOverview(rows, { kind: "all" }, new Date("2026-01-01"))).toMatchObject({ activities: 3, upcoming: 2 });
  });

  it("excludes cancelled manager activities from upcoming", () => {
    expect(projectManagerOverview([activity("cancelled", new Date("2026-06-01"), "cancelled")], { kind: "all" }, new Date("2026-01-01")).upcoming).toBe(0);
  });

  it("uses administrator report totals and gives a null average for zero students", () => {
    const activities: ActivityReport = { totals: { activities: 2, published: 1, completed: 1, cancelled: 0, registrationsConfirmed: 4, verifiedParticipations: 3 }, byStatus: [], byCategory: [], byOrganization: [] };
    const registrations: RegistrationReport = { totals: { confirmed: 4, waitlisted: 2, cancelled: 1 }, weekly: [] };
    const scores: TrainingScoreReport = { semesterId: null, totalStudents: 0, averageScore: null, distribution: [],
      coverage:{ scored:0,confirmedZero:0,incomplete:0,unavailable:0,noRecords:0,notAssessed:0 } };
    expect(projectAdminOverview(activities, registrations, scores)).toMatchObject({ activities: 2, verified: 3, confirmed: 4, waitlisted: 2, cancelled: 1, totalStudents: 0, averageScore: null });
  });
});
