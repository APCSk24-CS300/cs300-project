import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { expectNoA11yViolations, render, screen, waitFor, within } from "../../../../tests/test-utils";
import { OverviewData } from "./OverviewData";
import { registrationService } from "@/features/registrations/services/registration.service";
import { adminReportsService } from "@/features/admin-reports/services/admin-reports.service";
import type { MyRegistration, ManagedActivity } from "@/features/registrations/types/registration";
import type { ReportArea, ReportData } from "@/features/admin-reports/types/admin-reports";
import { ApiError } from "@/libs/api-client";

const FIXED_NOW = new Date(2026, 5, 15, 12, 0, 0, 0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FIXED_NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const registration = (
  status: MyRegistration["status"],
  id: string,
  registeredAt = new Date(2026, 5, 10, 12, 0, 0),
  startsAt = new Date(2026, 5, 20, 12, 0, 0),
  activityStatus: MyRegistration["activityStatus"] = "published",
): MyRegistration => ({
  id,
  activityId: id,
  activityTitle: id,
  activityStatus,
  status,
  attemptNumber: 1,
  registeredAt,
  confirmedAt: status === "confirmed" ? registeredAt : null,
  waitlistedAt: null,
  queuePosition: null,
  cancellationDeadline: null,
  canCancel: false,
  canLeaveWaitlist: false,
  sessions: [{ id: `${id}-s1`, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), location: null }],
});

const managed = (id: string, startsAt: Date | null, status: ManagedActivity["status"] = "published"): ManagedActivity => ({
  id,
  title: id,
  status,
  startsAt,
  capacity: 10,
  confirmedCount: 2,
  waitlistedCount: 1,
  cancelledCount: 3,
  waitlistEnabled: true,
  registrationOpensAt: new Date(2026, 0, 1),
  registrationClosesAt: new Date(2026, 11, 1),
});

const activityReport = (activities = 2, verified = 3): ReportData => ({
  area: "activities",
  data: {
    totals: { activities, published: activities, completed: 0, cancelled: 0, registrationsConfirmed: 4, verifiedParticipations: verified },
    byStatus: [],
    byCategory: [],
    byOrganization: [],
  },
});
const registrationReport = (totals = { confirmed: 4, waitlisted: 2, cancelled: 1 }, weekly = [{ weekStart: "2026-01-05", ...totals }]): ReportData => ({
  area: "registrations",
  data: { totals, weekly },
});
const scoreReport = (totalStudents = 3, averageScore: number | null = 71): ReportData => ({
  area: "training-scores",
  data: {
    semesterId: "20261",
    totalStudents,
    averageScore,
    coverage: { scored: totalStudents, confirmedZero: 0, incomplete: 0, unavailable: 0, noRecords: 0, notAssessed: 0 },
    distribution: totalStudents ? [{ range: "65-79", studentCount: totalStudents }] : [],
  },
});
const reportFor = (area: ReportArea): ReportData =>
  area === "activities" ? activityReport() : area === "registrations" ? registrationReport() : scoreReport();

describe("UC-32 overview", () => {
  it("shows distinct student registration states, deduplicates multi-session upcoming registrations, and passes accessibility", async () => {
    const multiSessionConfirmed = registration("confirmed", "confirmed");
    multiSessionConfirmed.sessions.push({
      id: "confirmed-s2",
      startsAt: new Date(2026, 6, 1, 12, 0, 0),
      endsAt: new Date(2026, 6, 1, 13, 0, 0),
      location: null,
    });
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([
      multiSessionConfirmed,
      registration("cancelled", "cancelled"),
      registration("waitlisted", "waitlisted"),
      registration("pending_approval", "pending"),
      registration("rejected", "rejected"),
    ]);

    const { container } = render(<OverviewData role="student" />);
    const states = await screen.findByText("Registration states");
    const article = within(states.closest("article")!);
    expect(article.getByText("1 confirmed")).toBeInTheDocument();
    expect(article.getByText("1 waitlisted · 1 pending · 1 cancelled · 1 rejected")).toBeInTheDocument();
    expect(within(screen.getByText("Upcoming activities").closest("article")!).getByText("1")).toBeInTheDocument();
    expect(screen.getByText(/unavailable until an authoritative student source/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("uses only managed activity results, verifies counts, and switches student/manager periods cleanly", async () => {
    const user = userEvent.setup();
    vi.spyOn(registrationService, "listManagedActivities").mockResolvedValue([
      managed("this-year", new Date(2026, 6, 1, 12, 0, 0)),
      managed("next-year", new Date(2027, 5, 1, 12, 0, 0)),
      managed("no-date", null),
    ]);

    const { container } = render(<OverviewData role="manager" />);
    const myActivities = await screen.findByText("My activities");
    expect(within(myActivities.closest("article")!).getByText("1")).toBeInTheDocument();
    const regStates = screen.getByText("Registration states").closest("article")!;
    expect(within(regStates).getByText("2 confirmed")).toBeInTheDocument();
    expect(within(regStates).getByText("1 waitlisted · 3 cancelled")).toBeInTheDocument();
    expect(within(screen.getByText("Upcoming activities").closest("article")!).getByText("1")).toBeInTheDocument();
    expect(screen.getByText(/Verification summaries are unavailable/)).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "all");
    expect(within(screen.getByText("My activities").closest("article")!).getByText("3")).toBeInTheDocument();
    expect(within(screen.getByText("Upcoming activities").closest("article")!).getByText("2")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("recalculates student summaries when switching between This year and All available records", async () => {
    const user = userEvent.setup();
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([
      registration("confirmed", "cur", new Date(2026, 2, 1), new Date(2026, 7, 1)),
      registration("confirmed", "old", new Date(2025, 10, 1), new Date(2027, 1, 1)),
    ]);

    render(<OverviewData role="student" />);
    await screen.findByText("Registration states");
    expect(within(screen.getByText("Registration states").closest("article")!).getByText("1 confirmed")).toBeInTheDocument();
    expect(within(screen.getByText("Upcoming activities").closest("article")!).getByText("1")).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "all");
    expect(within(screen.getByText("Registration states").closest("article")!).getByText("2 confirmed")).toBeInTheDocument();
    expect(within(screen.getByText("Upcoming activities").closest("article")!).getByText("2")).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "2026");
    expect(within(screen.getByText("Registration states").closest("article")!).getByText("1 confirmed")).toBeInTheDocument();
  });

  it("shares one administrator activities report request between activity and participation cards", async () => {
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation(async (area) => reportFor(area));
    const { container } = render(<OverviewData role="administrator" />);
    expect(await screen.findByText("Verified participation")).toBeInTheDocument();
    expect(getReport.mock.calls.filter(([area]) => area === "activities")).toHaveLength(1);
    const section = within(screen.getByRole("region", { name: "Overview" }));
    expect(section.getByText("System activities").closest("article")).toHaveTextContent("2");
    expect(section.getByText("Verified participation").closest("article")).toHaveTextContent("3");
    expect(section.getByText("Registration states").closest("article")).toHaveTextContent("4 confirmed");
    expect(section.getByText("Registration states").closest("article")).toHaveTextContent("2 waitlisted · 1 cancelled");
    expect(section.getByText("Average training score").closest("article")).toHaveTextContent("71");
    await expectNoA11yViolations(container);
  });

  it("filters all three administrator report areas between this year and all available records", async () => {
    const user = userEvent.setup();
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation(async (area) => reportFor(area));
    render(<OverviewData role="administrator" />);
    await screen.findByText("System activities");
    for (const area of ["activities", "registrations", "training-scores"] as const) {
      expect(getReport).toHaveBeenCalledWith(area, expect.objectContaining({ from: "2026-01-01", to: "2026-12-31" }));
    }
    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "all");
    await waitFor(() => {
      for (const area of ["activities", "registrations", "training-scores"] as const) {
        expect(getReport).toHaveBeenCalledWith(area, expect.objectContaining({ from: "", to: "" }));
      }
    });
    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "2026");
    await waitFor(() => expect(getReport.mock.calls.filter(([area, f]) => area === "activities" && f.from === "2026-01-01")).toHaveLength(2));
  });

  it("shows loading and removes old values while a new period request is pending", async () => {
    const user = userEvent.setup();
    const releases = new Map<ReportArea, (data: ReportData) => void>();
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation((area, filters) => {
      if (filters.from === "") return new Promise((resolve) => { releases.set(area, resolve); });
      return Promise.resolve(reportFor(area));
    });
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("System activities")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "all");
    expect(await screen.findByText(/Loading Activity and participation summaries/)).toBeInTheDocument();
    expect(screen.getAllByRole("status")).toHaveLength(3);
    expect(screen.queryByText("2", { exact: true })).not.toBeInTheDocument();
    releases.get("activities")?.(activityReport());
    releases.get("registrations")?.(registrationReport());
    releases.get("training-scores")?.(scoreReport());
    await waitFor(() => expect(screen.getByText("Verified participation")).toBeInTheDocument());
    expect(getReport).toHaveBeenCalled();
  });

  it("ignores an administrator report response that arrives after a period change", async () => {
    const user = userEvent.setup();
    let resolveOldActivity!: (report: ReportData) => void;
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation((area, filters) => {
      if (filters.from) {
        return new Promise((resolve) => {
          if (area === "activities") resolveOldActivity = resolve;
          else resolve(reportFor(area));
        });
      }
      return Promise.resolve(area === "activities" ? activityReport(8, 6) : reportFor(area));
    });
    render(<OverviewData role="administrator" />);
    await screen.findByRole("combobox", { name: "Reporting period" });
    await waitFor(() => expect(getReport.mock.calls.filter(([area, filters]) => area === "activities" && filters.from !== "")).toHaveLength(1));
    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "all");
    await waitFor(() => expect(within(screen.getByText("System activities").closest("article")!).getByText("8")).toBeInTheDocument());
    resolveOldActivity(activityReport(2, 3));
    await waitFor(() => expect(within(screen.getByText("System activities").closest("article")!).getByText("8")).toBeInTheDocument());
  });

  it("does not keep a previous administrator number when the new period fails", async () => {
    const user = userEvent.setup();
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation(async (area, filters) => {
      if (area === "activities" && !filters.from) throw new Error("offline");
      return reportFor(area);
    });
    render(<OverviewData role="administrator" />);
    await screen.findByText("System activities");
    expect(within(screen.getByText("System activities").closest("article")!).getByText("2")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "all");
    expect(await screen.findByText("Activity and participation summaries could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText("2", { exact: true })).not.toBeInTheDocument();
    expect(getReport).toHaveBeenCalled();
  });

  it("keeps unrelated administrator sources available and retries only the failed source", async () => {
    const user = userEvent.setup();
    let activityCalls = 0;
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation(async (area) => {
      if (area === "activities" && activityCalls++ === 0) throw new Error("offline");
      return reportFor(area);
    });
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("Activity and participation summaries could not be loaded.")).toBeInTheDocument();
    expect(await screen.findByText("Registration states")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Verified participation")).toBeInTheDocument();
    expect(getReport.mock.calls.filter(([area]) => area === "activities")).toHaveLength(2);
    expect(getReport.mock.calls.filter(([area]) => area === "registrations")).toHaveLength(1);
    expect(getReport.mock.calls.filter(([area]) => area === "training-scores")).toHaveLength(1);
  });

  it("shows explicit empty and real-zero states for student, manager, and administrator without retry", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([]);
    const student = render(<OverviewData role="student" />);
    expect(await screen.findByText("0 confirmed")).toBeInTheDocument();
    expect(within(screen.getByText("Upcoming activities").closest("article")!).getByText("0")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    student.unmount();

    vi.spyOn(registrationService, "listManagedActivities").mockResolvedValue([]);
    const manager = render(<OverviewData role="manager" />);
    expect(await screen.findByText("0 confirmed")).toBeInTheDocument();
    expect(within(screen.getByText("My activities").closest("article")!).getByText("0")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    manager.unmount();

    vi.spyOn(adminReportsService, "getReport").mockImplementation(async (area) =>
      area === "activities"
        ? activityReport(0, 0)
        : area === "registrations"
          ? registrationReport({ confirmed: 0, waitlisted: 0, cancelled: 0 }, [])
          : scoreReport(0, null),
    );
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("No score data")).toBeInTheDocument();
    expect(screen.getByText("No students with verified scores in the reporting period")).toBeInTheDocument();
    expect(screen.getByText("No activities in the reporting period")).toBeInTheDocument();
    expect(screen.getByText("No verified participation in the reporting period")).toBeInTheDocument();
    expect(screen.getByText("No registrations in the reporting period")).toBeInTheDocument();
    expect(screen.getByText("0 confirmed")).toBeInTheDocument();
  });

  it("supports isolated error recovery with Retry for student and manager sources", async () => {
    const user = userEvent.setup();
    const listMy = vi.spyOn(registrationService, "listMyRegistrations")
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce([registration("confirmed", "r1")]);
    const student = render(<OverviewData role="student" />);
    expect(await screen.findByText("Registration summaries could not be loaded.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("1 confirmed")).toBeInTheDocument();
    expect(listMy).toHaveBeenCalledTimes(2);
    student.unmount();

    const listManaged = vi.spyOn(registrationService, "listManagedActivities")
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce([managed("m1", new Date(2026, 6, 1))]);
    render(<OverviewData role="manager" />);
    expect(await screen.findByText("Activity summaries could not be loaded.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("2 confirmed")).toBeInTheDocument();
    expect(listManaged).toHaveBeenCalledTimes(2);
  });

  it("renders exact permitted destinations for each role", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([registration("confirmed", "x")]);
    const student = render(<OverviewData role="student" />);
    await screen.findByText("Upcoming activities");
    expect(screen.getAllByRole("link", { name: "View details →" }).map((link) => link.getAttribute("href"))).toEqual([
      "/student/calendar",
      "/student/registrations",
      "/student/registrations",
    ]);
    student.unmount();

    vi.spyOn(registrationService, "listManagedActivities").mockResolvedValue([managed("x", new Date(2026, 6, 1))]);
    const manager = render(<OverviewData role="manager" />);
    await screen.findByText("My activities");
    expect(screen.getAllByRole("link", { name: "View details →" }).map((link) => link.getAttribute("href"))).toEqual([
      "/manager/activities",
      "/manager/registrations",
      "/manager/activities",
      "/manager/reports",
    ]);
    manager.unmount();

    vi.spyOn(adminReportsService, "getReport").mockImplementation(async (area) => reportFor(area));
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("System activities")).toBeInTheDocument();
    const adminLinks = screen.getAllByRole("link", { name: "View details →" }).map((link) => link.getAttribute("href"));
    expect(adminLinks).toEqual(["/admin/reports", "/admin/reports", "/admin/reports", "/admin/reports"]);
  });

  it("shows a forbidden state without retry for student, manager, and administrator sources", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockRejectedValue(new ApiError({ status: 403, code: "FORBIDDEN" }));
    const student = render(<OverviewData role="student" />);
    expect(await screen.findByText("You do not have permission to view Registration summaries.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    student.unmount();

    vi.spyOn(registrationService, "listManagedActivities").mockRejectedValue(new ApiError({ status: 403, code: "FORBIDDEN" }));
    const manager = render(<OverviewData role="manager" />);
    expect(await screen.findByText("You do not have permission to view Activity summaries.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    manager.unmount();

    vi.spyOn(adminReportsService, "getReport").mockRejectedValue(new ApiError({ status: 403, code: "FORBIDDEN" }));
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("You do not have permission to view Activity and participation summaries.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});
