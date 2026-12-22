import { tEnglish } from "../../tests/english";
import { describe, expect, it } from "vitest";
import {
  NAVIGATION,
  flattenNav,
  getDashboardPath,
  getLoginHref,
  isPathAllowedForRole,
  isSafeRedirectPath,
  navigationForRole,
} from "@/libs/navigation";

describe("navigation", () => {
  it("resolves the dashboard of each role", () => {
    expect(getDashboardPath("student")).toBe("/student/dashboard");
    expect(getDashboardPath("manager")).toBe("/manager/dashboard");
    expect(getDashboardPath("administrator")).toBe("/admin/dashboard");
    expect(getDashboardPath(null)).toBe("/login");
  });

  it("lists exactly the FR-024 items, with only built pages available", () => {
    expect(NAVIGATION.student.map((i) => tEnglish(i.label))).toEqual([
      "Dashboard", "Activities", "DRS Management", "My Registrations", "Participation History", "My Requests", "Notifications",
      "Calendar", "AI Student Assistant", "University Links", "Profile", "Settings",
    ]);
    expect(NAVIGATION.manager.map((i) => tEnglish(i.label))).toEqual([
      "Dashboard", "Activities", "Registration Management", "Notifications",
      "Attendance and Results", "Appeals", "AI Student Assistant", "University Links", "Profile", "Settings",
    ]);
    expect(flattenNav(NAVIGATION.manager.filter((i) => i.id === "activities")).map((i) => [tEnglish(i.label), i.href])).toEqual([
      ["Activity Discovery", "/manager/activity-discovery"],
      ["Activity Management", "/manager/activities"],
      ["Activity Reports", "/manager/reports"],
    ]);
    expect(NAVIGATION.administrator.map((i) => tEnglish(i.label))).toEqual([
      "Dashboard", "User Management", "Organization Managers", "Programs & calendars", "Locations", "Activity Categories",
      "System Configuration", "Reports and Analytics", "Audit Logs", "AI Flag Review", "AI Monitoring", "University Links", "Profile", "Settings",
    ]);
    const available = Object.values(NAVIGATION)
      .flatMap(flattenNav)
      .filter((i) => i.status === "available")
      .map((i) => i.href);
    expect(available.sort()).toEqual(
      [
        "/admin/dashboard", "/admin/users", "/manager/appeals", "/admin/organizations", "/admin/audit-logs", "/admin/ai-flags", "/admin/ai", "/admin/configuration", "/admin/reports", "/admin/calendars", "/admin/locations",
        "/manager/dashboard", "/manager/assistant", "/manager/activity-discovery", "/manager/activities", "/manager/attendance-result", "/manager/registrations", "/manager/reports", "/student/dashboard",
        "/student/assistant", "/student/activities", "/student/participation-history", "/student/registrations", "/student/requests",
        "/notifications", "/notifications", "/student/calendar",
        "/services", "/services", "/services",
        "/profile", "/profile", "/profile",
        "/settings", "/settings", "/settings",
      ].sort(),
    );
  });

  it("shows UC-21 only in the manager area", () => {
    expect(NAVIGATION.manager.find(item => item.ucId === "UC-21")).toMatchObject({ href: "/manager/attendance-result", status: "available" });
    expect(isPathAllowedForRole("/manager/attendance-result", "student")).toBe(false);
    expect(isPathAllowedForRole("/manager/attendance-result", "administrator")).toBe(false);
  });

  it("activates the UC-23 route only for students", () => {
    const path = "/student/participation-history";
    expect(NAVIGATION.student.find(item => item.ucId === "UC-23")).toMatchObject({ href: path, status: "available" });
    expect(isPathAllowedForRole(path, "student")).toBe(true);
    expect(isPathAllowedForRole(path, "manager")).toBe(false);
    expect(isPathAllowedForRole(path, "administrator")).toBe(false);
  });

  it.each([true, false])("places UC-22 after attendance for authorized managers (mock: %s)", (mockMode) => {
    const path = "/manager/non-activity-training-scores";
    const items = navigationForRole("manager", mockMode, ["score.submit"]);
    const attendance = items.findIndex(item => item.ucId === "UC-21");
    const item = items[attendance + 1];
    expect(item).toMatchObject({ href: path, status: "available", label: "nav.nonActivityTrainingScores" });
    expect(navigationForRole("manager", mockMode, ["attendance.record"]).some(item => item.ucId === "UC-22")).toBe(false);
    expect(navigationForRole("student", mockMode, ["score.submit"]).some(item => item.ucId === "UC-22")).toBe(false);
    expect(isPathAllowedForRole(path, "student")).toBe(false);
    expect(isPathAllowedForRole(path, "administrator")).toBe(false);
  });

  it("reuses the UC-24 slot for an authorized student in both modes", () => {
    const path = "/student/training-scores";
    const items = navigationForRole("student", true, ["score.read_own"]).filter(item => item.ucId === "UC-24");
    expect(items).toEqual([{ id: "drs", label: "nav.myTrainingScores", href: path, status: "available", ucId: "UC-24" }]);
    expect(navigationForRole("student", false, ["score.read_own"]).filter(item => item.ucId === "UC-24")).toEqual(items);
    expect(navigationForRole("student", true, ["participation.read_own"])).toBe(NAVIGATION.student);
    for (const role of ["manager", "administrator"] as const) {
      expect(navigationForRole(role, true, ["score.read_own"]).some(item => item.ucId === "UC-24")).toBe(false);
      expect(isPathAllowedForRole(path, role)).toBe(false);
    }
  });

  it("builds safe login hrefs", () => {
    expect(getLoginHref("/#services")).toBe("/login?redirectTo=%2F%23services");
    expect(getLoginHref()).toBe("/login");
    expect(getLoginHref("https://evil.example")).toBe("/login");
  });

  it("rejects unsafe redirect targets", () => {
    expect(isSafeRedirectPath("//evil.example")).toBe(false);
    expect(isSafeRedirectPath("/login")).toBe(false);
    expect(isSafeRedirectPath("/student/dashboard")).toBe(true);
  });

  it("only allows return paths inside the user's own area", () => {
    expect(isPathAllowedForRole("/student/dashboard", "student")).toBe(true);
    expect(isPathAllowedForRole("/admin/users", "student")).toBe(false);
    expect(isPathAllowedForRole("/admin/users?page=2", "administrator")).toBe(true);
    expect(isPathAllowedForRole("/#services", "manager")).toBe(true);
    expect(isPathAllowedForRole("https://evil.example", "manager")).toBe(false);
  });
  it("/services is a safe return path for every role", () => {
    for (const role of ["student", "manager", "administrator"] as const) {
      expect(isPathAllowedForRole("/services", role)).toBe(true);
    }
    expect(getLoginHref("/services")).toBe("/login?redirectTo=%2Fservices");
    expect(isPathAllowedForRole("/admin/services", "student")).toBe(false);
  });
  it("Profile is one shared, available /profile item for every role", () => {
    for (const role of ["student", "manager", "administrator"] as const) {
      const profile = NAVIGATION[role].find((i) => i.id === "profile");
      expect(profile).toMatchObject({ href: "/profile", status: "available", ucId: "UC-03" });
      expect(isPathAllowedForRole("/profile", role)).toBe(true);
    }
  });
  it("Settings is the last item of every role's navigation (specs/008-user-settings)", () => {
    for (const role of ["student", "manager", "administrator"] as const) {
      expect(NAVIGATION[role].at(-1)).toMatchObject({ id: "settings", href: "/settings", status: "available" });
    }
  });
});
