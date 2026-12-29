import { describe, expect, it } from "vitest";
import { readDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

/** Calls the mock API and checks every documented response against openapi.yaml. */
async function call(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, email = "admin@example.invalid") {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenFor(email)}`, ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  assertMatchesContract(method, path, res.status, json);
  return { status: res.status, body: json, etag: res.headers.get("ETag") };
}

const permId = (code: string) => readDb().permissions.find((p) => p.code === code)!.id;

describe("role permissions (UC-29)", () => {
  it("lists permissions and a role with its ETag", async () => {
    expect((await call("GET", "/admin/permissions")).body.data.some((p: { code: string }) => p.code === "audit.read")).toBe(true);
    const one = await call("GET", "/admin/roles/role-manager/permissions");
    expect(one.etag).toBe('"1"');
  });

  it("replaces the set with a reason, bumps the version, and rejects a stale If-Match", async () => {
    const ids = [permId("activity.manage"), permId("attendance.record")];
    const done = await call("PUT", "/admin/roles/role-manager/permissions", { permissionIds: ids, reason: "Narrower manager default" }, { "If-Match": '"1"' });
    expect(done.status).toBe(200);
    expect(done.etag).toBe('"2"');
    expect(done.body.data.permissions.map((p: { code: string }) => p.code).sort()).toEqual(["activity.manage", "attendance.record"]);
    const stale = await call("PUT", "/admin/roles/role-manager/permissions", { permissionIds: ids, reason: "Again" }, { "If-Match": '"1"' });
    expect(stale.status).toBe(412);
    expect((await call("PUT", "/admin/roles/role-manager/permissions", { permissionIds: ids })).status).toBe(400);
    expect((await call("PUT", "/admin/roles/role-manager/permissions", { permissionIds: ["nope"], reason: "x" })).status).toBe(400);
    expect((await call("PUT", "/admin/roles/role-unknown/permissions", { permissionIds: [], reason: "x" })).status).toBe(404);
  });

  it("never removes an administration permission from the administrator role", async () => {
    const res = await call("PUT", "/admin/roles/role-administrator/permissions", { permissionIds: [permId("reports.view")], reason: "Trim" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("ROLE_POLICY_VIOLATION");
    expect(res.body.message).toContain("users.manage");
  });

  it("permission endpoints are for administrators only", async () => {
    expect((await call("GET", "/admin/permissions", undefined, {}, "manager1@example.invalid")).status).toBe(403);
  });
});

describe("GET /admin/audit-logs (UC-29, UC-30)", () => {
  it("lists every change newest first with actor, reason, before and after", async () => {
    const id = readDb().users.find((u) => u.email === "manager1@example.invalid")!.id;
    await call("PATCH", `/admin/users/${id}`, { fullName: "Renamed Manager", reason: "Name fix" });
    await call("PUT", `/admin/users/${id}/role`, { role: "administrator", reason: "Promoted" });
    const list = await call("GET", "/admin/audit-logs");
    expect(list.status).toBe(200);
    expect(list.body.data.items.map((e: { action: string }) => e.action).slice(0, 2)).toEqual(["user.role.update", "user.update"]);
    expect(list.body.data.items[0]).toMatchObject({ reason: "Promoted", beforeValues: { role: "manager" }, afterValues: { role: "administrator" } });
    expect(list.body.data.items[0].actor.fullName).toBeTruthy();
  });

  it("filters, paginates and validates dates", async () => {
    const id = readDb().users.find((u) => u.email === "manager1@example.invalid")!.id;
    await call("PATCH", `/admin/users/${id}`, { fullName: "A", reason: "r" });
    await call("PATCH", `/admin/users/${id}/status`, { status: "inactive", reason: "r" });
    expect((await call("GET", "/admin/audit-logs?action=user.status.update")).body.data.items).toHaveLength(1);
    expect((await call("GET", "/admin/audit-logs?limit=1&page=2")).body.data.items).toHaveLength(1);
    expect((await call("GET", "/admin/audit-logs?from=2099-01-01")).body.data.items).toHaveLength(0);
    expect((await call("GET", "/admin/audit-logs?from=2026-12-02&to=2026-12-01")).status).toBe(400);
  });

  it("the audit log is for administrators only", async () => {
    expect((await call("GET", "/admin/audit-logs", undefined, {}, "student1@example.invalid")).status).toBe(403);
  });
});
