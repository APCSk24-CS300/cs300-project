import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "../../../../tests/test-utils";
import { StudentSemesterSummary } from "./StudentSemesterSummary";
import { registrationService } from "@/features/registrations/services/registration.service";
import type { ActivityRegistrationDetail, MyRegistration } from "@/features/registrations/types/registration";
import { ApiError } from "@/libs/api-client";
import { trainingScoresApi, type PolicySummary } from "@/features/student-training-scores/training-scores-api";

const MID_SEMESTER = new Date("2026-10-15T12:00:00.000Z");

const policySummary: PolicySummary = {
  semesterId: "1",
  policyKey: null,
  interpretationRevision: null,
  resultStage: "live",
  status: "available",
  total: 68,
  minimum: 0,
  maximum: 100,
  provisionalTotal: 68,
  confirmedZero: false,
  semesterCapExcess: null,
  classificationStatus: "incomplete",
  classification: null,
  categories: [],
  reasonCodes: [],
};

beforeEach(() => {
  vi.spyOn(trainingScoresApi, "currentPolicySummary").mockResolvedValue(policySummary);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(MID_SEMESTER);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function reg(id: string, status: MyRegistration["status"]): MyRegistration {
  return {
    id,
    activityId: id,
    activityTitle: `Activity ${id}`,
    activityStatus: "published",
    status,
    attemptNumber: 1,
    registeredAt: new Date("2026-10-01T02:00:00.000Z"),
    confirmedAt: status === "confirmed" ? new Date("2026-10-01T02:00:00.000Z") : null,
    waitlistedAt: null,
    queuePosition: null,
    cancellationDeadline: null,
    canCancel: false,
    canLeaveWaitlist: false,
    sessions: [],
  };
}

function activityDetail(
  id: string,
  options: {
    semesters?: { id: number; name: string; startsAt: Date; endsAt: Date }[];
    scoringSemester?: { id: number; name: string } | null;
  } = {},
): ActivityRegistrationDetail {
  const current = { id: 1, name: "Q1/2026", startsAt: new Date("2026-09-01T00:00:00.000Z"), endsAt: new Date("2027-01-31T23:59:59.000Z") };
  return {
    id,
    title: `Activity ${id}`,
    category: "Volunteer",
    organization: "Youth Union",
    startsAt: new Date("2026-10-20T02:00:00.000Z"),
    endsAt: new Date("2026-10-20T05:00:00.000Z"),
    location: "Campus",
    sessionCount: 1,
    capacity: 20,
    confirmedCount: 5,
    availableSeats: 15,
    waitlistEnabled: false,
    waitlistCount: 0,
    registrationOpensAt: new Date("2026-09-15T00:00:00.000Z"),
    registrationClosesAt: new Date("2026-10-19T00:00:00.000Z"),
    registrationState: "open",
    myRegistration: null,
    description: null,
    eligibilityNotes: null,
    eligibleFaculties: [],
    eligible: true,
    sessions: [],
    hasSelectableSessions: false,
    minSessionsRequired: null,
    cancellationDeadline: null,
    waitlistAvailable: false,
    semester: current,
    semesters: options.semesters ?? [current],
    scoringSemester: options.scoringSemester ?? null,
  };
}

describe("StudentSemesterSummary", () => {
  it("shows independent loading states for registrations and the policy score", () => {
    vi.mocked(trainingScoresApi.currentPolicySummary).mockImplementation(() => new Promise(() => {}));
    vi.spyOn(registrationService, "listMyRegistrations").mockImplementation(() => new Promise(() => {}));
    render(<StudentSemesterSummary />);
    expect(screen.getByText("…")).toBeInTheDocument();
    expect(screen.getByText("Loading your current-semester training score.")).toBeInTheDocument();
    expect(screen.getByText("Loading your current-semester registrations.")).toBeInTheDocument();
  });

  it("renders zero counts when there are only cancelled or rejected registrations", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([
      reg("r1", "cancelled"),
      reg("r2", "rejected"),
    ]);
    render(<StudentSemesterSummary />);
    const countCard = (await screen.findByText("Registered activities this semester")).closest("article")!;
    expect(within(countCard).getByText("0")).toBeInTheDocument();
    expect(await screen.findByText("68 / 100")).toBeInTheDocument();
  });

  it("counts active registrations by semester membership and displays the independent policy score", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([
      reg("A1", "confirmed"),
      reg("A2", "confirmed"),
      reg("A3", "waitlisted"),
      reg("A4", "pending_approval"),
      reg("A5", "confirmed"),
    ]);
    const otherSemester = { id: 2, name: "Q2/2026", startsAt: new Date("2027-02-01T00:00:00.000Z"), endsAt: new Date("2027-06-30T23:59:59.000Z") };
    vi.spyOn(registrationService, "getActivity").mockImplementation(async (id) => {
      if (id === "A2") return activityDetail(id, { scoringSemester: { id: 2, name: "Q2/2026" } });
      if (id === "A5") return activityDetail(id, { semesters: [otherSemester] });
      return activityDetail(id);
    });

    render(<StudentSemesterSummary />);
    const countCard = (await screen.findByText("Registered activities this semester")).closest("article")!;
    expect(within(countCard).getByText("4")).toBeInTheDocument();
    expect(within(countCard).getByText(/Q1\/2026/)).toBeInTheDocument();

    const scoreCard = screen.getByRole("heading", { name: "Training scores" }).closest("article")!;
    expect(await within(scoreCard).findByText("68 / 100")).toBeInTheDocument();
    expect(within(scoreCard).getByRole("link", { name: "View training scores" })).toHaveAttribute("href", "/student/training-scores");
    expect(screen.queryByText(/Mock estimate/)).not.toBeInTheDocument();
  });

  it("surfaces partial-data qualifier when some activity details fail, and keeps the score visible when registrations are forbidden", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([reg("A1", "confirmed"), reg("A2", "confirmed")]);
    vi.spyOn(registrationService, "getActivity").mockImplementation(async (id) => {
      if (id === "A2") throw new Error("detail failed");
      return activityDetail(id);
    });

    const partial = render(<StudentSemesterSummary />);
    const countCard = screen.getByRole("heading", { name: "Registered activities this semester" }).closest("article")!;
    expect(await within(countCard).findByText(/Q1\/2026 · partial data/)).toBeInTheDocument();
    expect(within(countCard).getByText("1")).toBeInTheDocument();
    partial.unmount();

    vi.spyOn(registrationService, "listMyRegistrations").mockRejectedValueOnce(new ApiError({ status: 403, code: "FORBIDDEN" }));
    render(<StudentSemesterSummary />);
    const forbidden = await screen.findByText("You do not have permission to view current-semester registrations.");
    expect(within(forbidden.closest("article")!).getByText("—")).toBeInTheDocument();
    expect(await screen.findByText("68 / 100")).toBeInTheDocument();
  });
});
