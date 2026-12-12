import { tEnglish } from "../../../../tests/english";
import { act } from "@testing-library/react";
import { refreshTestLocale } from "../../../../tests/intl";
import viMessages from "@/messages/vi.json";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RoleDashboard } from "@/features/dashboard";
import { DASHBOARD_SECTIONS } from "@/features/dashboard/config/dashboard-sections";
import { NAVIGATION, flattenNav } from "@/libs/navigation";
import { ROLE_CODES, ROLE_LABEL, type RoleCode } from "@/libs/roles";
import { registrationService } from "@/features/registrations/services/registration.service";
import { trainingScoresApi, type PolicySummary } from "@/features/student-training-scores/training-scores-api";
import { expectNoA11yViolations, render, screen, within } from "../../../../tests/test-utils";

afterEach(() => vi.restoreAllMocks());

vi.mock("@/features/dashboard/hooks/useAdminDashboardData", () => ({
  useAdminDashboardData: () => ({ status: "success", data: { totalUsers: 0, studentCount: 0, managerCount: 0, adminCount: 0, facultiesCount: 0, faculties: [], recentUsers: [] }, error: null, retry: vi.fn() }),
}));

const user = (role: RoleCode) => ({
  fullName: `Test ${role}`,
  email: `${role}@example.invalid`,
  role,
  studentNumber: role === "student" ? "23127001" : null,
  faculty: role === "student" ? { name: "Computer and Information Technology field" } : null,
});

describe("RoleDashboard (UC-32, FR-025)", () => {
  it("localizes the overview and student summary on a global language change", async () => {
    vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([]);
    render(<RoleDashboard user={user("student")} />);
    expect(await screen.findByText("Registered activities this semester")).toBeInTheDocument();
    act(() => { document.cookie = "locale=vi; Path=/"; refreshTestLocale(); });
    expect(screen.getByRole("heading", { name: viMessages.dashboard.home.overview })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: viMessages.dashboard.sections.student.upcoming.title })).toBeInTheDocument();
    expect(screen.getByText(viMessages.dashboard.semester.registered)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: viMessages.dashboard.actions.calendar })).toHaveAttribute("href", "/student/calendar");
    expect(screen.queryByText("Registered activities this semester")).not.toBeInTheDocument();
  });
  it.each(ROLE_CODES)("shows greeting, account details, shortcuts and a role overview for %s", async (role) => {
    if (role === "student") {
      vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([]);
      vi.spyOn(trainingScoresApi,"currentPolicySummary").mockResolvedValue(score("available",0));
    }
    const { container } = render(<RoleDashboard user={user(role)} />);
    expect(screen.getByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByText(`Welcome, Test ${role}`)).toBeInTheDocument();
    expect(screen.getByText(`${role}@example.invalid`)).toBeInTheDocument();
    expect(screen.getByText(tEnglish(ROLE_LABEL[role]))).toBeInTheDocument();
    if (role === "student") {
      expect(screen.getByText("23127001")).toBeInTheDocument();
      expect(screen.getByText("Computer and Information Technology field")).toBeInTheDocument();
    }

    const shortcuts = within(screen.getByRole("region", { name: "Shortcuts" }));
    for (const item of flattenNav(NAVIGATION[role]).filter((i) => i.id !== "dashboard" && i.id !== "settings")) {
      expect(shortcuts.getByText(tEnglish(item.label))).toBeInTheDocument();
      if (item.status === "available") {
        expect(shortcuts.getByRole("link", { name: new RegExp(tEnglish(item.label)) })).toHaveAttribute("href", item.href);
      }
    }
    expect(shortcuts.queryAllByRole("link")).toHaveLength(
      flattenNav(NAVIGATION[role]).filter((i) => i.id !== "dashboard" && i.id !== "settings" && i.status === "available").length,
    );

    const overview = screen.getByRole("region", { name: "Overview" });
    const overviewActions: Record<RoleCode, [string, string, string][]> = {
      student: [["Open calendar", "/student/calendar", "upcoming"], ["View registrations", "/student/registrations", "registrations"], ["View notifications", "/notifications", "requests"]],
      manager: [["Manage activities", "/manager/activities", "activities"], ["View registrations", "/manager/registrations", "registrations"], ["Manage activities", "/manager/activities", "upcoming"], ["View reports", "/manager/reports", "verifications"]],
      administrator: [["View reports", "/admin/reports", "activity"], ["View reports", "/admin/reports", "registrations"], ["View reports", "/admin/reports", "participation"], ["View reports", "/admin/reports", "scores"]],
    };
    for (const [label, href, id] of overviewActions[role]) {
      const section = DASHBOARD_SECTIONS[role].find((item) => item.id === id)!;
      const card = within(overview).getByRole("heading", { name: section.title }).parentElement!.parentElement!.parentElement!;
      expect(within(card).getByRole("link", { name: label })).toHaveAttribute("href", href);
    }
    if (role === "student") {
      await within(overview).findByText("Registered activities this semester");
      expect(await within(overview).findByText("0 / 100")).toBeInTheDocument();
      expect(within(overview).getByText("Confirmed zero")).toBeInTheDocument();
      expect(within(overview).getByRole("link",{ name:"View training scores" })).toHaveAttribute("href","/student/training-scores");
    }
    await expectNoA11yViolations(container);
  });

  it.each([
    ["incomplete","The assessment is incomplete."],
    ["unavailable","Some approved score sources are unavailable."],
  ] as const)("shows %s evidence without a numeric total",async (status,label) => {
    vi.spyOn(registrationService,"listMyRegistrations").mockResolvedValue([]);
    vi.spyOn(trainingScoresApi,"currentPolicySummary").mockResolvedValue(score(status,null));
    render(<RoleDashboard user={user("student")} />);
    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.queryByText("0 / 100")).not.toBeInTheDocument();
  });
});

function score(status: PolicySummary["status"],total: number | null): PolicySummary {
  return { semesterId:"20261",policyKey:null,interpretationRevision:null,status,total,
    semesterCapExcess:null,classificationStatus:"incomplete",classification:null,categories:[],reasonCodes:[] };
}
