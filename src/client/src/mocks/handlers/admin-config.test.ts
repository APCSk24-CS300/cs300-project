import { describe, expect, it } from "vitest";
import { ensureConfig } from "@/mocks/db/config";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

async function call(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, email = "admin@example.invalid") {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${tokenFor(email)}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  assertMatchesContract(method, path, res.status, json);
  return { status: res.status, body: json, etag: res.headers.get("ETag") };
}

const policy = (over: Record<string, unknown> = {}) => ({ semesterId: "20262", activationAt: "2027-02-01T00:00:00+07:00", weight: 1, minPoints: 0, maxPoints: 10, semesterCap: 30, ...over });

describe("categories (UC-30)", () => {
  it("lists with usage, creates, renames with If-Match and rejects duplicates and stale versions", async () => {
    const list = await call("GET", "/admin/activity-categories");
    expect(list.body.data.map((c: { name: string; activityCount: number }) => [c.name, c.activityCount])).toEqual([["Volunteering", 3], ["Research", 0]]);
    expect((await call("GET", "/admin/activity-categories?includeInactive=maybe")).status).toBe(400);
    const created = await call("POST", "/admin/activity-categories", { name: " Sports ", description: "Teams" });
    expect(created.status).toBe(201);
    expect(created.body.data.name).toBe("Sports");
    expect((await call("POST", "/admin/activity-categories", { name: "sports" })).body.code).toBe("DUPLICATE_VALUE");
    expect((await call("POST", "/admin/activity-categories", { name: " " })).status).toBe(400);
    const id = created.body.data.id;
    expect((await call("PATCH", `/admin/activity-categories/${id}`, { name: "Sports and games" }, { "If-Match": '"1"' })).etag).toBe('"2"');
    expect((await call("PATCH", `/admin/activity-categories/${id}`, { description: "Late" }, { "If-Match": '"1"' })).status).toBe(412);
    expect((await call("PATCH", "/admin/activity-categories/999", { name: "x" })).status).toBe(404);
  });

  it("a category used by activities cannot be removed; an unused one is deactivated (A6)", async () => {
    const blocked = await call("DELETE", "/admin/activity-categories/1");
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("CATEGORY_IN_USE");
    expect((await call("PATCH", "/admin/activity-categories/1", { isActive: false })).body.code).toBe("CATEGORY_IN_USE");
    expect((await call("DELETE", "/admin/activity-categories/2")).status).toBe(200);
    expect((await call("GET", "/admin/activity-categories")).body.data).toHaveLength(1);
    expect(readDb().audit?.map((a) => a.action)).toContain("category.deactivate");
  });

  it("is for administrators only", async () => {
    expect((await call("GET", "/admin/activity-categories", undefined, {}, "manager1@example.invalid")).status).toBe(403);
  });
});

describe("criteria and policy versions (UC-30)", () => {
  it("lists criteria with their rule versions and award counts, and creates and deactivates", async () => {
    const list = await call("GET", "/admin/score-criteria");
    const community = list.body.data.find((c: { code: string }) => c.code === "SEED-COMMUNITY");
    expect(community.awardCount).toBe(5);
    expect([community.policyVersions[0].status, community.policyVersions[0].isUsed]).toEqual(["active", true]);
    const created = await call("POST", "/admin/score-criteria", { code: "NEW-CRIT", name: "New criterion" });
    expect(created.status).toBe(201);
    expect((await call("POST", "/admin/score-criteria", { code: "new-crit", name: "Again" })).body.code).toBe("DUPLICATE_VALUE");
    expect((await call("POST", "/admin/score-criteria", { code: "bad code!", name: "x" })).status).toBe(400);
    expect((await call("DELETE", `/admin/score-criteria/${created.body.data.id}`)).status).toBe(200);
    expect((await call("GET", "/admin/score-criteria/999")).status).toBe(404);
  });

  it("a new range is a draft; duplicates, used times and bad ranges are refused", async () => {
    expect((await call("POST", "/admin/score-criteria/1/policy-versions", policy({ minPoints: 12, maxPoints: 8 }))).status).toBe(400);
    expect((await call("POST", "/admin/score-criteria/1/policy-versions", policy({ semesterId: "30000" }))).status).toBe(400);
    const created = await call("POST", "/admin/score-criteria/1/policy-versions", policy());
    expect(created.status).toBe(201);
    expect(created.body.data.status).toBe("draft");
    expect((await call("POST", "/admin/score-criteria/1/policy-versions", policy())).body.code).toBe("DUPLICATE_VALUE");
    expect((await call("POST", "/admin/score-criteria/1/policy-versions", policy({ semesterId: "20261", activationAt: "2026-09-01T00:00:00+07:00" }))).body.code).toBe("POLICY_VERSION_IMMUTABLE");
  });

  it("future-semester configuration is scheduled, the current rule stays active, history and awards are unchanged", async () => {
    const before = JSON.stringify(ensureConfig(readDb()).versions.find((v) => v.id === "1"));
    const created = await call("POST", "/admin/score-criteria/1/policy-versions", policy({ semesterId: "20261", activationAt: "2027-01-10T00:00:00+07:00", maxPoints: 20 }));
    const id = created.body.data.id;
    const preview = await call("POST", `/admin/score-criteria/1/policy-versions/${id}/preview`);
    expect(preview.body.data.currentVersion.id).toBe("1");
    expect(preview.body.data.existingAwardCount).toBe(5);
    const activated = await call("POST", `/admin/score-criteria/1/policy-versions/${id}/activate`, { reason: "Next term" });
    expect(activated.body.data.status).toBe("scheduled");
    const versions = (await call("GET", "/admin/score-criteria/1/policy-versions")).body.data;
    expect(versions.find((v: { id: string }) => v.id === "1").status).toBe("active");
    expect(JSON.stringify(ensureConfig(readDb()).versions.find((v) => v.id === "1"))).toBe(before);
    expect(ensureConfig(readDb()).awardsByCriterion["1"]).toBe(5);
    expect((await call("POST", `/admin/score-criteria/1/policy-versions/${id}/activate`, {})).body.code).toBe("INVALID_STATE");
  });

  it("activating a version already in effect supersedes the earlier one without touching its awards", async () => {
    const created = await call("POST", "/admin/score-criteria/1/policy-versions", policy({ semesterId: "20261", activationAt: "2026-10-01T00:00:00+07:00", maxPoints: 15 }));
    const id = created.body.data.id;
    expect((await call("POST", `/admin/score-criteria/1/policy-versions/${id}/activate`, {}, { "If-Match": '"9"' })).status).toBe(412);
    const activated = await call("POST", `/admin/score-criteria/1/policy-versions/${id}/activate`, {}, { "If-Match": '"1"' });
    expect(activated.body.data.status).toBe("active");
    const versions = (await call("GET", "/admin/score-criteria/1/policy-versions")).body.data;
    expect(versions.find((v: { id: string }) => v.id === "1")).toMatchObject({ status: "superseded", isUsed: true });
    updateDb(() => undefined);
    expect(ensureConfig(readDb()).awardsByCriterion["1"]).toBe(5);
  });
});
