import { describe, expect, it } from "vitest";
import { dashboardHref } from "./overview-links";

describe("dashboard summary destinations", () => {
  it.each([
    ["student", "calendar", "/student/calendar"],
    ["student", "registrations", "/student/registrations"],
    ["manager", "activities", "/manager/activities"],
    ["manager", "registrations", "/manager/registrations"],
    ["manager", "attendance", "/manager/attendance-result"],
    ["manager", "reports", "/manager/reports"],
    ["administrator", "reports", "/admin/reports"],
  ] as const)("resolves available %s destination %s", (role, id, href) => {
    expect(dashboardHref(role, id)).toBe(href);
  });

  it.each([
    ["student", "drs"],
    ["administrator", "categories"],
    ["student", "reports"],
    ["manager", "calendar"],
    ["administrator", "registrations"],
  ] as const)("omits unavailable or another role's destination %s/%s", (role, id) => {
    expect(dashboardHref(role, id)).toBeUndefined();
  });
});
