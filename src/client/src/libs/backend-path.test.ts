import { describe, expect, it } from "vitest";
import { isAllowedBackendPath, isAuthPath } from "@/libs/backend-path";

describe("isAllowedBackendPath", () => {
  it("allows exactly the operations the client calls", () => {
    for (const p of [
      "hub/services", "hub/services/3", "admin/services", "admin/services/3",
      "auth/login", "auth/logout", "auth/me", "profile/password",
      "admin/users", "admin/users/7", "admin/faculties", "admin/roles", "admin/roles/r1/permissions",
      "activities/landing", "profile", "profile/avatar",
      "profile/avatar/files/4f1c2a3b-0000-4000-8000-123456789abc.png", "profile/avatar/files/a.jpg",
      "admin/semesters", "admin/organizations", "admin/permissions", "admin/audit-logs", "admin/imports", "admin/imports/abc", "admin/imports/abc/confirm",
      "admin/activity-categories", "admin/activity-categories/2", "admin/score-criteria", "admin/score-criteria/1",
      "admin/score-criteria/1/policy-versions", "admin/score-criteria/1/policy-versions/3/activate",
      "admin/score-criteria/1/policy-versions/3/preview", "admin/reports/overview", "admin/reports/activities",
      "admin/reports/registrations", "admin/reports/training-scores",
    ]) {
      expect(isAllowedBackendPath(p), p).toBe(true);
    }
  });

  it("allows every /admin path the admin feature services call (real mode would 404 otherwise)", () => {
    const sources = import.meta.glob("/src/features/admin-*/services/*.service.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const paths = new Set<string>();
    for (const source of Object.values(sources)) {
      for (const m of source.matchAll(/["`]\/(admin\/[^"`?$]*)/g)) paths.add(m[1].replace(/\/$/, "/x"));
    }
    expect(paths.size).toBeGreaterThan(8);
    for (const p of paths) {
      // a template like `/admin/reports/${area}` stops at "${": check every report area instead
      if (p === "admin/reports/x") continue;
      expect(isAllowedBackendPath(p), p).toBe(true);
    }
  });

  it("blocks everything else", () => {
    for (const p of [
      "", "hub", "admin", "admin/servicesX", "ai/chat", "auth/register", "auth", "profilex", "profile/avatars",
      "hub/../admin/users", "hub//x", "hub/%2e%2e/x", "admin/users/../../ai/chat", "health",
      "admin/reports", "admin/reports/other", "admin/audit-logs/1", "admin/permissions/x", "admin/semesters/1", "admin/organizations/1", "admin/organizations/1/members", "admin/imports/../users",
    ]) {
      expect(isAllowedBackendPath(p), p).toBe(false);
    }
  });

  it("recognises sign-in and session paths", () => {
    expect(isAuthPath("auth/login")).toBe(true);
    expect(isAuthPath("auth/me")).toBe(true);
    expect(isAuthPath("hub/services")).toBe(false);
  });

  it("allows one safe avatar file name only (plan 006 step 7)", () => {
    for (const p of [
      "profile/avatar/files", "profile/avatar/files/", "profile/avatar/files/a/b.png", "profile/avatar/files/..",
      "profile/avatar/files/%2e%2e", "profile/avatar/files/a%2Fb.png", "profile/avatar/files/.png",
    ]) {
      expect(isAllowedBackendPath(p), p).toBe(false);
    }
  });
});
