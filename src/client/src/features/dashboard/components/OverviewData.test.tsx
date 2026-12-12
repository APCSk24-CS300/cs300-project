import { afterEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor, within } from "../../../../tests/test-utils";
import { OverviewData } from "./OverviewData";
import { registrationService } from "@/features/registrations/services/registration.service";
import { adminReportsService } from "@/features/admin-reports/services/admin-reports.service";
import type { MyRegistration, ManagedActivity } from "@/features/registrations/types/registration";
import type { ReportArea, ReportData } from "@/features/admin-reports/types/admin-reports";
import { ApiError } from "@/libs/api-client";

afterEach(() => vi.restoreAllMocks());

const registration = (status: MyRegistration["status"], id: string, registeredAt = new Date(), startsAt = new Date(Date.now() + 86_400_000), activityStatus: MyRegistration["activityStatus"] = "published"): MyRegistration => ({
  id, activityId: id, activityTitle: id, activityStatus, status, attemptNumber: 1, registeredAt,
  confirmedAt: status === "confirmed" ? new Date() : null, waitlistedAt: null, queuePosition: null, cancellationDeadline: null, canCancel: false, canLeaveWaitlist: false,
  sessions: [{ id, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), location: null }],
});

const managed = (id: string, startsAt: Date | null, status: ManagedActivity["status"] = "published"): ManagedActivity => ({
  id, title: id, status, startsAt, capacity: 10, confirmedCount: 2, waitlistedCount: 1, cancelledCount: 3, waitlistEnabled: true,
  registrationOpensAt: new Date("2026-01-01"), registrationClosesAt: new Date("2026-12-01"),
});

const activityReport = (activities = 2, verified = 3): ReportData => ({ area: "activities", data: { totals: { activities, published: activities, completed: 0, cancelled: 0, registrationsConfirmed: 4, verifiedParticipations: verified }, byStatus: [], byCategory: [], byOrganization: [] } });
const registrationReport = (totals = { confirmed: 4, waitlisted: 2, cancelled: 1 }, weekly = [{ weekStart: "2026-01-05", ...totals }]): ReportData => ({ area: "registrations", data: { totals, weekly } });
const scoreReport = (totalStudents = 3, averageScore = 71): ReportData => ({ area: "training-scores", data: { semesterId: "20261", totalStudents, averageScore,
  coverage:{ scored:totalStudents,confirmedZero:0,incomplete:0,unavailable:0,noRecords:0,notAssessed:0 },
  distribution: totalStudents ? [{ range: "65-79", studentCount: totalStudents }] : [] } });
const reportFor = (area: ReportArea): ReportData => area === "activities" ? activityReport() : area === "registrations" ? registrationReport() : scoreReport();

describe("UC-32 overview", () => {
  it("shows distinct student registration states and counts a confirmed upcoming registration once", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([
      registration("confirmed", "confirmed"), registration("cancelled", "cancelled"), registration("waitlisted", "waitlisted"),
      registration("pending_approval", "pending"), registration("rejected", "rejected"),
    ]);
    render(<OverviewData role="student" />);
    const states = await screen.findByText("Registration states");
    const article = within(states.closest("article")!);
    expect(article.getByText("1 confirmed")).toBeInTheDocument();
    expect(article.getByText("1 waitlisted · 1 pending · 1 cancelled · 1 rejected")).toBeInTheDocument();
    expect(within(screen.getByText("Upcoming activities").closest("article")!).getByText("1")).toBeInTheDocument();
    expect(screen.getByText(/unavailable until an authoritative student source/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("uses only managed activity results and applies the selected calendar year", async () => {
    vi.spyOn(registrationService, "listManagedActivities").mockResolvedValue([
      managed("this-year", new Date(Date.now() + 86_400_000)),
      managed("next-year", new Date(`${new Date().getFullYear() + 1}-06-01T10:00:00`)),
      managed("no-date", null),
    ]);
    render(<OverviewData role="manager" />);
    expect(await screen.findByText("My activities")).toBeInTheDocument();
    expect(within(screen.getByText("Upcoming activities").closest("article")!).getByText("1")).toBeInTheDocument();
    expect(screen.getByText(/Verification summaries are unavailable/)).toBeInTheDocument();
  });

  it("shares one administrator activities report request between activity and participation cards", async () => {
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation(async area => reportFor(area));
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("Verified participation")).toBeInTheDocument();
    expect(getReport.mock.calls.filter(([area]) => area === "activities")).toHaveLength(1);
    const section = within(screen.getByRole("region", { name: "Overview" }));
    expect(section.getByText("System activities").closest("article")).toHaveTextContent("2");
    expect(section.getByText("Registration states").closest("article")).toHaveTextContent("4 confirmed");
    expect(section.getByText("Registration states").closest("article")).toHaveTextContent("2 waitlisted · 1 cancelled");
  });

  it("filters administrator reports to this year and all available records", async () => {
    const user = userEvent.setup();
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation(async area => reportFor(area));
    render(<OverviewData role="administrator" />);
    await screen.findByText("System activities");
    const year = new Date().getFullYear();
    expect(getReport).toHaveBeenCalledWith("activities", expect.objectContaining({ from: `${year}-01-01`, to: `${year}-12-31` }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Reporting period" }), "all");
    await waitFor(() => expect(getReport).toHaveBeenCalledWith("activities", expect.objectContaining({ from: "", to: "" })));
  });

  it("shows loading and removes old values while a new period request is pending", async () => {
    const user = userEvent.setup();
    const releases = new Map<ReportArea, (data: ReportData) => void>();
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation((area, filters) => {
      if (filters.from === "") return new Promise(resolve => { releases.set(area, resolve); });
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
      if (filters.from) return new Promise(resolve => { if (area === "activities") resolveOldActivity = resolve; else resolve(reportFor(area)); });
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
    const getReport = vi.spyOn(adminReportsService, "getReport").mockImplementation(async area => {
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
  });

  it("shows an explicit empty score state for a zero-student report", async () => {
    vi.spyOn(adminReportsService, "getReport").mockImplementation(async area => area === "training-scores" ? scoreReport(0, 0) : reportFor(area));
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("No score data")).toBeInTheDocument();
    expect(screen.getByText("No students with verified scores in the reporting period")).toBeInTheDocument();
  });

  it("explains empty activity and registration reports while preserving real zero totals", async () => {
    vi.spyOn(adminReportsService, "getReport").mockImplementation(async area => area === "activities" ? activityReport(0, 0) : area === "registrations" ? registrationReport({ confirmed: 0, waitlisted: 0, cancelled: 0 }, []) : reportFor(area));
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("No activities in the reporting period")).toBeInTheDocument();
    expect(screen.getByText("No verified participation in the reporting period")).toBeInTheDocument();
    expect(screen.getByText("No registrations in the reporting period")).toBeInTheDocument();
    expect(screen.getByText("0 confirmed")).toBeInTheDocument();
  });

  it("renders permitted destinations for each role", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([registration("confirmed", "x")]);
    const student = render(<OverviewData role="student" />);
    await screen.findByText("Upcoming activities");
    expect(screen.getAllByRole("link", { name: "View details →" }).map(link => link.getAttribute("href"))).toEqual(expect.arrayContaining(["/student/calendar", "/student/registrations"]));
    student.unmount();

    vi.spyOn(registrationService, "listManagedActivities").mockResolvedValue([managed("x", new Date())]);
    const manager = render(<OverviewData role="manager" />);
    await screen.findByText("My activities");
    expect(screen.getAllByRole("link", { name: "View details →" }).map(link => link.getAttribute("href"))).toContain("/manager/activities");
    manager.unmount();

    vi.spyOn(adminReportsService, "getReport").mockImplementation(async area => reportFor(area));
    render(<OverviewData role="administrator" />);
    expect(await screen.findByText("System activities")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "View details →" }).every(link => link.getAttribute("href") === "/admin/reports")).toBe(true);
  });

  it("shows a forbidden state without retry for a forbidden source", async () => {
    vi.spyOn(registrationService, "listManagedActivities").mockRejectedValue(new ApiError({ status: 403, code: "FORBIDDEN" }));
    render(<OverviewData role="manager" />);
    expect(await screen.findByText("You do not have permission to view Activity summaries.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});
