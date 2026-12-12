import { describe, expect, it } from "vitest";
import { dashboardHref } from "./overview-links";

describe("dashboard summary destinations", () => {
  it.each([
    ["student", "activities", "/student/activities"],
    ["student", "calendar", "/student/calendar"],
    ["student", "registrations", "/student/registrations"],
    ["student", "requests", "/student/requests"],
    ["student", "participation-history", "/student/participation-history"],
    ["student", "notifications", "/notifications"],
    ["manager", "activities", "/manager/activities"],
    ["manager", "registrations", "/manager/registrations"],
    ["manager", "attendance", "/manager/attendance-result"],
    ["manager", "appeals", "/manager/appeals"],
    ["manager", "notifications", "/notifications"],
    ["administrator", "users", "/admin/users"],
    ["administrator", "configuration", "/admin/configuration"],
    ["administrator", "reports", "/admin/reports"],
    ["administrator", "audit", "/admin/audit-logs"],
  ] as const)("resolves available %s destination %s", (role, id, href) => {
    expect(dashboardHref(role, id)).toBe(href);
  });

  it.each([
    ["student", "drs"],
    ["administrator", "categories"],
    ["student", "reports"],
    ["manager", "calendar"],
    ["administrator", "registrations"],
    ["student", "nonexistent"],
  ] as const)("omits coming-soon, cross-role, or unknown destination %s/%s", (role, id) => {
    expect(dashboardHref(role, id)).toBeUndefined();
  });

  it("documents current dev limitation: nested manager children (activity-reports) and missing top-level reports return undefined", () => {
    // dashboardHref inspects only top-level NAVIGATION[role] without flattenNav (see docs/tests/fg13-homepage-overview.md).
    expect(dashboardHref("manager", "reports")).toBeUndefined();
    expect(dashboardHref("manager", "activity-reports")).toBeUndefined();
  });
});
