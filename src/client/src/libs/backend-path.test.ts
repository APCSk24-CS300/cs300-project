import { describe, expect, it } from "vitest";
import { forwardTimeoutMs, isAllowedBackendPath, isAuthPath, requestForwardMethods } from "@/libs/backend-path";
import { isActivityIdSegment } from "@/libs/backend-path";

describe("isAllowedBackendPath", () => {
  it("forwards the notification inbox and only supported notification operations", () => {
    for (const path of ["notifications", "notifications/unread-count", "notifications/preferences", "notifications/101/read", "notifications/101/target", "notifications/101/delivery/retry"]) {
      expect(isAllowedBackendPath(path), path).toBe(true);
    }
    for (const path of ["notifications/101", "notifications/101/delete", "notifications/101/read/extra", "notifications/abc/read", "notifications/../read", "notifications/%2F/read", "notifications/101/delivery", "notifications/101/delivery/retry/extra"]) {
      expect(isAllowedBackendPath(path), path).toBe(false);
    }
  });
  it("allows exactly the operations the client calls", () => {
    for (const p of [
      "hub/services", "hub/services/3", "admin/services", "admin/services/3",
      "auth/login", "auth/logout", "auth/me", "profile/password",
      "admin/users", "admin/users/7", "admin/faculties", "admin/roles", "admin/roles/r1/permissions",
      "activities/landing", "profile", "profile/avatar", "ai/chat", "ai/me/quota", "admin/ai/flags", "admin/ai/flags/12", "calendar", "calendar/export",
      "profile/avatar/files/4f1c2a3b-0000-4000-8000-123456789abc.png", "profile/avatar/files/a.jpg",
      "admin/semesters", "admin/organizations", "activities/ACT001/attachments/7", "manager/activities/ACT001/attachments", "manager/activities/ACT001/attachments/7", "admin/organizations/12/members", "admin/organizations/12/members/305", "admin/permissions", "admin/audit-logs", "admin/imports", "admin/imports/abc", "admin/imports/abc/confirm",
      "admin/activity-categories", "admin/activity-categories/2", "admin/score-criteria", "admin/score-criteria/1",
      "admin/score-criteria/1/policy-versions", "admin/score-criteria/1/policy-versions/3/activate",
      "admin/score-criteria/1/policy-versions/3/preview", "admin/reports/overview", "admin/reports/activities",
      "admin/reports/registrations", "admin/reports/training-scores",
      "manager/activities", "manager/activities/ACT001", "manager/activities/ACT001/publish", "manager/activities/ACT001/transitions",
      "manager/activities/ACT001/announcements", "manager/activities/ACT001/announcements/7/notifications/retry",
      "manager/organizations", "manager/faculties", "manager/categories", "manager/semesters", "manager/training-sections", "manager/training-sections/suggestions", "manager/imports", "manager/imports/abc", "manager/imports/abc/confirm",
      "manager/imports/templates/activities",
      "training-scores/me/policy-summary", "training-scores/me/current-policy-summary", "training-scores/me/policy-contributions",
      "manager/training-score-evidence/options", "manager/training-score-evidence/records", "manager/training-score-evidence/previews",
      "manager/training-score-evidence/previews/4f1c2a3b-0000-4000-8000-123456789abc/confirm",
      "manager/reports/activities", "manager/reports/registrations", "manager/reports/training-scores",
      "manager/reports/activities/export", "manager/reports/registrations/export", "manager/reports/training-scores/export",
      "activities/ACT001", "activities/SEED-ACT-COMPLETED",
    ]) {
      expect(isAllowedBackendPath(p), p).toBe(true);
    }
  });

  it("allows only canonical attendance-preview, roster, and review shapes", () => {
    const preview = "manager/attendance-previews/4f1c2a3b-0000-4000-8000-123456789abc";
    expect(isAllowedBackendPath(preview)).toBe(true);
    expect(isAllowedBackendPath(`${preview}/confirm`)).toBe(true);
    expect(isAllowedBackendPath(`${preview}/export`)).toBe(false);
    expect(isAllowedBackendPath("manager/activities/F7-ACT/sessions/1/attendance/previews")).toBe(true);
    expect(isAllowedBackendPath("manager/activities/F7-ACT/sessions/x/attendance")).toBe(false);
    expect(isAllowedBackendPath("manager/activities/F7-ACT/participation-review")).toBe(true);
    expect(isAllowedBackendPath("manager/activities/F7-ACT/participation-review/verify")).toBe(true);
    expect(isAllowedBackendPath("manager/activities/F7-ACT/participation-review/admin")).toBe(false);
    expect(isAllowedBackendPath("manager/non-activity-scores/criteria")).toBe(true);
    expect(isAllowedBackendPath("participation/me/1")).toBe(true);
    expect(isAllowedBackendPath("training-scores/me/criteria/1/contributions")).toBe(true);
  });

  it("allows the revised queue, session, draft, history, proposal and official version paths", () => {
    const root = "manager/attendance-result";
    const activity = root + "/activities/F7-ACT";
    const draft = root + "/previews/4f1c2a3b-0000-4000-8000-123456789abc";
    for (const path of [root + "/activities", activity, activity + "/history", activity + "/proposal", activity + "/versions",
      activity + "/versions/1", activity + "/export", activity + "/sessions/1",
      activity + "/sessions/1/previews", activity + "/sessions/1/delete-list", draft, draft + "/confirm"]) {
      expect(isAllowedBackendPath(path), path).toBe(true);
    }
    for (const path of [activity + "/proposal/confirm", activity + "/versions/0", activity + "/versions/1/confirm", draft + "/history", activity + "/sessions/x",
      activity + "/history/admin", activity + "/export/1", "manager/activities/F7-ACT/sessions/1/attendance/history"]) {
      expect(isAllowedBackendPath(path), path).toBe(false);
    }
  });

  it("allows only canonical Activity score finalization paths", () => {
    const root = "manager/training-score-evidence/activities/";
    for (const id of ["F7-ACT", "a".repeat(64)]) {
      expect(isAllowedBackendPath(root + id + "/finalization")).toBe(true);
    }
    for (const path of [root + "F7-ACT", root + "F7-ACT/finalization/extra",
      root + "-bad/finalization", root + "a%2Fb/finalization", root + "../finalization",
      root + "a".repeat(65) + "/finalization", root + "F7-ACT/other"]) {
      expect(isAllowedBackendPath(path), path).toBe(false);
    }
  });

  it("forwards both scoped Request review-context operations and no unrelated methods", () => {
    const path = "manager/appeals/42/review-context";
    expect(isAllowedBackendPath(path)).toBe(true);
    expect(requestForwardMethods(path)).toEqual(["GET", "POST"]);
    expect(requestForwardMethods("manager/appeals/42/open")).toEqual(["POST"]);
    expect(requestForwardMethods("manager/appeals/42/actions")).toEqual(["POST"]);
    for (const invalid of [path + "/extra", "manager/appeals/0/review-context",
      "manager/appeals/../review-context", "manager/appeals/42/other"]) {
      expect(requestForwardMethods(invalid), invalid).toEqual([]);
      expect(isAllowedBackendPath(invalid), invalid).toBe(false);
    }
  });

  it("keeps the student activity id apart from the landing operation (D-025)", () => {
    expect(isActivityIdSegment("ACT001")).toBe(true);
    expect(isActivityIdSegment("SEED-ACT-COMPLETED")).toBe(true);
    expect(isActivityIdSegment("landing")).toBe(false);
    expect(isActivityIdSegment("")).toBe(false);
    expect(isActivityIdSegment("a b")).toBe(false);
    expect(isActivityIdSegment("-x")).toBe(false);
    expect(isActivityIdSegment("a".repeat(65))).toBe(false);
    // the landing operation itself stays allowed through its own exact entry
    expect(isAllowedBackendPath("activities/landing")).toBe(true);
  });

  it("allows every /manager and /activities path the manager feature services call", () => {
    const sources = import.meta.glob("/src/features/manager-*/services/*.service.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const paths = new Set<string>();
    for (const source of Object.values(sources)) {
      for (const m of source.matchAll(/["`]\/((?:manager|activities)\/[^"`?$]*)/g)) paths.add(m[1]!.replace(/\/$/, ""));
    }
    for (const p of paths) {
      // a template such as `/manager/activities/${id}/publish` is checked with a concrete id
      expect(isAllowedBackendPath(p.replace(/\$\{[^}]*\}/g, "ACT001")), p).toBe(true);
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
      // `/admin/organizations/${id}/members` stops at "${": the member paths are asserted above
      if (p === "admin/organizations/x") continue;
      // `/admin/ai/flags/${id}` stops at "${": numeric flag ids are asserted above
      if (p === "admin/ai/flags/x") continue;
      // `/admin/ai/users/${id}/quota` stops at "${": the quota paths are asserted below
      if (p === "admin/ai/users/x") continue;
      // `/admin/ai/knowledge/${type}/${id}` stops at "${": the knowledge paths are asserted below
      if (p === "admin/ai/knowledge/x") continue;
      expect(isAllowedBackendPath(p), p).toBe(true);
    }
  });

  it("allows the AI monitoring paths (specs/005 FR-025 to FR-027), and only those shapes", () => {
    for (const path of ["admin/ai/usage/summary", "admin/ai/usage/series", "admin/ai/usage/top-users", "admin/ai/requests",
      "admin/ai/requests/6f1c2a9e-0b7d-4a51-9c43-2f8e1d5a7b10", "admin/ai/settings", "admin/ai/users/23127001/quota", "admin/ai/users/SEED-ADMIN/quota"]) {
      expect(isAllowedBackendPath(path), path).toBe(true);
    }
    for (const path of ["admin/ai/usage", "admin/ai/requests/12", "admin/ai/users/a/b/quota", "admin/ai/users/x", "admin/ai/users/../quota", "admin/ai/settings/x"]) {
      expect(isAllowedBackendPath(path), path).toBe(false);
    }
  });

  it("allows the AI knowledge paths (specs/005 T076), and only those shapes", () => {
    for (const path of ["admin/ai/knowledge", "admin/ai/knowledge/hosting_rule/outdoor-2026", "admin/ai/knowledge/venue_list/venues.v2",
      "admin/ai/knowledge/faq/faq_1", "admin/ai/knowledge/procedure/how-to-appeal"]) {
      expect(isAllowedBackendPath(path), path).toBe(true);
    }
    for (const path of ["admin/ai/knowledge/blog/x", "admin/ai/knowledge/faq", "admin/ai/knowledge/faq/Upper", "admin/ai/knowledge/faq/-x",
      "admin/ai/knowledge/faq/x/y", "admin/ai/knowledge/faq/..", "admin/ai/knowledge/reindex"]) {
      expect(isAllowedBackendPath(path), path).toBe(false);
    }
    expect(forwardTimeoutMs("admin/ai/knowledge")).toBeGreaterThan(60_000);
  });

  it("allows the admin reference data and lookup paths of specs/020, and only those shapes", () => {
    for (const path of [
      "admin/programs", "admin/programs/4", "admin/academic-years/3", "admin/campuses", "admin/buildings/2", "admin/rooms", "admin/rooms/12",
      "admin/term-calendars", "admin/term-calendars/6", "admin/term-calendars/6/next-year-draft", "admin/terms", "admin/terms/21",
      "admin/program-calendars", "admin/program-calendars/9", "admin/organizations/17",
      "lookups/programs", "lookups/locations", "lookups/organizations", "lookups/my-terms",
    ]) expect(isAllowedBackendPath(path), path).toBe(true);
    for (const path of [
      "admin/programs/abc", "admin/programs/0", "admin/programs/4/next-year-draft", "admin/terms/21/next-year-draft", "admin/rooms/1/2",
      "admin/term-calendars/x/next-year-draft", "admin/organizations/x", "lookups", "lookups/anything", "lookups/programs/1", "admin/campuses/%2e%2e",
    ]) expect(isAllowedBackendPath(path), path).toBe(false);
  });

  it("blocks everything else", () => {
    for (const p of [
      "", "hub", "admin", "admin/servicesX", "ai/prompt", "ai/chat/x", "ai/me/quota/x", "ai/me", "admin/ai", "admin/ai/flags/0", "admin/ai/flags/x", "admin/ai/flags/1/extra", "auth/register", "auth", "profilex", "profile/avatars",
      "hub/../admin/users", "hub//x", "hub/%2e%2e/x", "admin/users/../../ai/chat", "health",
      "admin/reports", "admin/reports/other", "admin/audit-logs/1", "admin/permissions/x", "admin/semesters/1", "admin/organizations/x", "admin/organizations/1/other", "admin/organizations/x/members", "admin/organizations/1/members/x", "admin/organizations/1/members/2/3", "admin/organizations/1/members/%2e%2e", "admin/imports/../users",
      "manager", "manager/other", "manager/reports", "manager/reports/other", "manager/reports/activities/other", "manager/activities/../admin/users",
      "manager/organizations/1", "manager/training-sections/3.3", "manager/training-sections/suggestions/x", "activities/ACT001/attachments", "activities/ACT001/attachments/x", "activities/ACT001/attachments/7/extra", "activities/landing/attachments/7", "activities/me/followed/extra", "activities/ACT001/extra", "activities/a b",
    ]) {
      expect(isAllowedBackendPath(p), p).toBe(false);
    }
  });

  it("allows exactly the Activity Registration operations (spec 009)", () => {
    for (const p of [
      "activities", "activities/open", "activities/me/followed", "activities/ACT001", "activities/ACT001/follow", "activities/ACT001/registrations",
      "registrations/me", "registrations/42", "registrations/42/cancel",
      "manager/activities", "manager/activities/ACT001/registrations", "manager/registrations/42/cancel",
      "manager/registrations/activities",
    ]) {
      expect(isAllowedBackendPath(p), p).toBe(true);
    }
    for (const p of [
      "activities/ACT001/registrations/1", "activities/ACT001/x", "registrations", "registrations/42/delete",
      "manager", "manager/registrations/42", "manager/users", "activities/..",
      "activities/a%2Fb", "registrations/42/cancel/x",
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

  it("waits longer for the AI assistant than for other calls", () => {
    expect(forwardTimeoutMs("ai/chat")).toBeGreaterThan(20_000);
    expect(forwardTimeoutMs("manager/training-sections/suggestions")).toBeGreaterThan(20_000);
    expect(forwardTimeoutMs("manager/training-sections")).toBe(10_000);
    expect(forwardTimeoutMs("hub/services")).toBe(10_000);
  });
});
