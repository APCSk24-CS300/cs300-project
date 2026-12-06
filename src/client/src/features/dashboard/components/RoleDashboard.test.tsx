import { afterEach, describe, expect, it, vi } from "vitest";
import { RoleDashboard } from "@/features/dashboard";
import { NAVIGATION } from "@/libs/navigation";
import { ROLE_CODES, ROLE_LABEL, type RoleCode } from "@/libs/roles";
import { registrationService } from "@/features/registrations/services/registration.service";
import { adminReportsService } from "@/features/admin-reports/services/admin-reports.service";
import type { ReportArea, ReportData } from "@/features/admin-reports/types/admin-reports";
import { expectNoA11yViolations, render, screen, within } from "../../../../tests/test-utils";

afterEach(() => vi.restoreAllMocks());

const report = (area: ReportArea): ReportData => area === "activities"
  ? { area, data: { totals: { activities: 0, published: 0, completed: 0, cancelled: 0, registrationsConfirmed: 0, verifiedParticipations: 0 }, byStatus: [], byCategory: [], byOrganization: [] } }
  : area === "registrations"
    ? { area, data: { totals: { confirmed: 0, waitlisted: 0, cancelled: 0 }, weekly: [] } }
    : { area, data: { semesterId: null, totalStudents: 0, averageScore: 0, distribution: [] } };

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
  it.each(ROLE_CODES)("shows greeting, account details, shortcuts and a role overview for %s", async (role) => {
    if (role === "student") vi.spyOn(registrationService, "listMyRegistrations").mockResolvedValue([]);
    if (role === "manager") vi.spyOn(registrationService, "listManagedActivities").mockResolvedValue([]);
    if (role === "administrator") vi.spyOn(adminReportsService, "getReport").mockImplementation(async area => report(area));
    const { container } = render(<RoleDashboard user={user(role)} />);
    expect(screen.getByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByText(`Welcome, Test ${role}`)).toBeInTheDocument();
    expect(screen.getByText(`${role}@example.invalid`)).toBeInTheDocument();
    expect(screen.getByText(ROLE_LABEL[role])).toBeInTheDocument();
    if (role === "student") {
      expect(screen.getByText("23127001")).toBeInTheDocument();
      expect(screen.getByText("Computer and Information Technology field")).toBeInTheDocument();
    }

    const shortcuts = within(screen.getByRole("region", { name: "Shortcuts" }));
    for (const item of NAVIGATION[role].filter((i) => i.id !== "dashboard" && i.id !== "settings")) {
      expect(shortcuts.getByText(item.label)).toBeInTheDocument();
      if (item.status === "available") {
        expect(shortcuts.getByRole("link", { name: new RegExp(item.label) })).toHaveAttribute("href", item.href);
      }
    }
    expect(shortcuts.queryAllByRole("link")).toHaveLength(
      NAVIGATION[role].filter((i) => i.id !== "dashboard" && i.id !== "settings" && i.status === "available").length,
    );

    const overview = screen.getByRole("region", { name: "Overview" });
    expect(within(overview).getByRole("combobox", { name: "Reporting period" })).toBeInTheDocument();
    expect(within(overview).getAllByRole("status").length).toBeGreaterThan(0);
    if (role === "student") await within(overview).findByText("Registration states");
    if (role === "manager") await within(overview).findByText("My activities");
    if (role === "administrator") {
      await within(overview).findByText("System activities");
      await within(overview).findByText("Registration states");
      await within(overview).findByText("Average training score");
    }
    await expectNoA11yViolations(container);
  });
});
