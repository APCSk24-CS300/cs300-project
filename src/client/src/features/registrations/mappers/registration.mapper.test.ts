import { describe, expect, it } from "vitest";
import {
  mapActivityDetail,
  mapMyRegistration,
  toManagerFilterQuery,
  toRegisterRequestDTO,
  toRegistrationProblem,
} from "@/features/registrations/mappers/registration.mapper";
import type { ActivityDetailDTO, MyRegistrationDTO } from "@/features/registrations/types/registration.dto";
import { ApiError } from "@/libs/api-client";

const detailDTO: ActivityDetailDTO = {
  id: "ACT-1", title: "Workshop", category: "Academic", organization: "FIT",
  startsAt: "2026-12-10T01:00:00.000Z", endsAt: "2026-12-11T03:00:00.000Z", location: "I.32", sessionCount: 2,
  capacity: 10, confirmedCount: 10, availableSeats: -1, waitlistEnabled: false, waitlistCount: 0,
  registrationOpensAt: "2026-11-25T00:00:00.000Z", registrationClosesAt: "2026-12-05T00:00:00.000Z",
  registrationState: "full", myRegistration: null,
  description: null, eligibilityNotes: null, eligibleFaculties: [], eligible: true,
  sessions: [
    { id: "1", startsAt: "2026-12-10T01:00:00.000Z", endsAt: "2026-12-10T03:00:00.000Z", location: "I.32", capacity: 2, confirmedCount: 2 },
    { id: "2", startsAt: "2026-12-11T01:00:00.000Z", endsAt: "2026-12-11T03:00:00.000Z", location: "I.32", capacity: null, confirmedCount: 8 },
  ],
  minSessionsRequired: 2, cancellationDeadline: "2026-12-07T01:00:00.000Z", waitlistAvailable: false,
};

describe("registration mappers", () => {
  it("maps the detail into dates, full sessions and selectability", () => {
    const detail = mapActivityDetail(detailDTO);
    expect(detail.startsAt).toEqual(new Date("2026-12-10T01:00:00.000Z"));
    expect(detail.availableSeats).toBe(0);
    expect(detail.hasSelectableSessions).toBe(true);
    expect(detail.sessions.map((s) => s.isFull)).toEqual([true, false]);
    expect(detail.cancellationDeadline).toEqual(new Date("2026-12-07T01:00:00.000Z"));
  });

  it("drops the queue position unless waitlisted", () => {
    const dto: MyRegistrationDTO = {
      id: "7", activityId: "A", activityTitle: "A", activityStatus: "published", status: "confirmed", attemptNumber: 1,
      registeredAt: "2026-11-30T00:00:00.000Z", confirmedAt: "2026-11-30T00:00:00.000Z", waitlistedAt: null,
      queuePosition: 3, sessions: [], cancellationDeadline: null, canCancel: false, canLeaveWaitlist: false,
    };
    expect(mapMyRegistration(dto).queuePosition).toBeNull();
    expect(mapMyRegistration({ ...dto, status: "waitlisted" }).queuePosition).toBe(3);
  });

  it("sends only set request fields and builds the filter query", () => {
    expect(toRegisterRequestDTO({})).toEqual({});
    expect(toRegisterRequestDTO({ sessionIds: [], joinWaitlist: false })).toEqual({});
    expect(toRegisterRequestDTO({ sessionIds: ["1"], joinWaitlist: true, acknowledgeConflicts: true }))
      .toEqual({ sessionIds: ["1"], joinWaitlist: true, acknowledgeConflicts: true });
    expect(toManagerFilterQuery({})).toBe("");
    expect(toManagerFilterQuery({ status: "waitlisted", enrollmentYear: 2024, q: "  an " })).toBe("?status=waitlisted&enrollmentYear=2024&q=an");
  });

  it("turns API errors into problems with codes and display text", () => {
    const conflict = new ApiError({
      status: 409, code: "DUPLICATE_VALUE", message: "This activity overlaps with your other registrations",
      details: [
        { field: "sessionIds", code: "SCHEDULE_CONFLICT", message: "Overlaps with \"Run\"" },
        { field: "sessionIds", code: "SCHEDULE_CONFLICT", message: "Overlaps with \"Talk\"" },
      ],
    });
    expect(toRegistrationProblem(conflict)).toEqual({
      code: "SCHEDULE_CONFLICT", message: "This activity overlaps with your other registrations",
      details: ["Overlaps with \"Run\"", "Overlaps with \"Talk\""], forbidden: false,
    });
    const full = new ApiError({ status: 409, code: "DUPLICATE_VALUE", message: "This activity is full", details: [{ field: "activity", code: "ACTIVITY_FULL", message: "This activity is full" }] });
    expect(toRegistrationProblem(full)).toMatchObject({ code: "ACTIVITY_FULL", details: [] });
    expect(toRegistrationProblem(new ApiError({ status: 403, code: "FORBIDDEN", message: "Not yours" }))).toMatchObject({ forbidden: true, code: null });
    expect(toRegistrationProblem(new ApiError({ status: 0, code: "NETWORK_ERROR" })).message).toMatch(/unavailable/i);
    expect(toRegistrationProblem(new Error("x")).code).toBeNull();
  });

  it("maps 007 activity discovery fields, unlimited capacity, session access modes, and announcements", () => {
    const discoveryDTO: ActivityDetailDTO = {
      ...detailDTO,
      capacity: null,
      availableSeats: null,
      minSessionsRequired: 1,
      minAttendedSessions: 2,
      activityStatus: "ongoing",
      semester: { id: 1, name: "2026-2027/1", startsAt: "2026-09-01T00:00:00.000Z", endsAt: "2027-01-15T00:00:00.000Z" },
      semesters: [
        { id: 1, name: "2026-2027/1", startsAt: "2026-09-01T00:00:00.000Z", endsAt: "2027-01-15T00:00:00.000Z" },
        { id: 2, name: "2026-2027/2", startsAt: "2027-02-01T00:00:00.000Z", endsAt: "2027-06-15T00:00:00.000Z" },
      ],
      scoringSemester: { id: 2, name: "2026-2027/2" },
      topic: "a",
      eligibleEnrollmentYears: [2024, 2025],
      score: { basePoints: 5, criterionId: "99", criterion: "Volunteer" },
      announcements: [{ id: "10", title: "Room change", body: "Online", publishedAt: "2026-12-08T01:00:00.000Z" }],
      isFollowed: true,
      sessions: [
        { id: "1", startsAt: "2026-12-10T01:00:00.000Z", endsAt: "2026-12-10T03:00:00.000Z", location: null, capacity: null, confirmedCount: 5, accessMode: "online", accessLink: "https://meet.example.edu/1" },
      ],
    };
    const mapped = mapActivityDetail(discoveryDTO);
    expect(mapped.capacity).toBeNull();
    expect(mapped.availableSeats).toBeNull();
    expect(mapped.minAttendedSessions).toBe(2);
    expect(mapped.minSessionsRequired).toBe(2);
    expect(mapped.activityStatus).toBe("ongoing");
    expect(mapped.semesters).toHaveLength(2);
    expect(mapped.semesters?.[1]?.startsAt).toEqual(new Date("2027-02-01T00:00:00.000Z"));
    expect(mapped.scoringSemester).toEqual({ id: 2, name: "2026-2027/2" });
    expect(mapped.topic).toBe("a");
    expect(mapped.eligibleEnrollmentYears).toEqual([2024, 2025]);
    expect(mapped.score).toEqual({ basePoints: 5, criterionId: "99", criterion: "Volunteer" });
    expect(mapped.isFollowed).toBe(true);
    expect(mapped.announcements?.[0]?.publishedAt).toEqual(new Date("2026-12-08T01:00:00.000Z"));
    expect(mapped.sessions[0]?.accessMode).toBe("online");
    expect(mapped.sessions[0]?.accessLink).toBe("https://meet.example.edu/1");
  });
});
