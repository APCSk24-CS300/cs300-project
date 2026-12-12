import { describe, expect, it } from "vitest";
import { ownCodes } from "@/mocks/db/permissions";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

/** The mock follows the permission rules of the server (specs/008-permission-model), checked against openapi.yaml. */

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

async function call(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, as = "admin@example.invalid") {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenFor(as)}`, ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  assertMatchesContract(method, path, res.status, json);
  return { status: res.status, body: json, etag: res.headers.get("ETag") };
}

const idsOf = (...codes: string[]) => readDb().permissions.filter((p) => codes.includes(p.code)).map((p) => p.id);
const codesOf = (id: string) => ownCodes(readDb(), readDb().users.find((u) => u.id === id)!);
const idsOfAccount = (id: string) => idsOf(...codesOf(id));

function addAdministrator() {
  updateDb((db) => {
    db.users.push({ ...db.users.find((u) => u.id === "user-003")!, id: "user-900", email: "admin2@example.invalid", fullName: "Second Admin" });
  });
}

describe("account permissions", () => {
  it("returns the set, the allowed set, the default, an ETag and why it is read-only", async () => {
    const res = await call("GET", "/admin/users/user-001/permissions");
    expect(res.status).toBe(200);
    expect(res.etag).toBe('"1"');
    expect(res.body.data.allowed.map((permission: { code: string }) => permission.code)).toEqual([
      "activity.discovery.read", "ai.chat", "appeal.submit", "hub.services.read",
      "participation.read_own", "registration.create", "score.read_own",
    ]);
    expect(res.body.data.readOnlyReason).toBeNull();
    expect((await call("GET", "/admin/users/user-003/permissions")).body.data.readOnlyReason).toBe("self");
    expect((await call("GET", "/admin/users/nobody/permissions")).status).toBe(404);
    expect((await call("GET", "/admin/users/user-001/permissions", undefined, {}, "manager1@example.invalid")).status).toBe(403);
  });

  it("refuses ai.usage.read for a student through every operation (SC-002)", async () => {
    const forbidden = idsOf("ai.usage.read");
    const create = { email: "s9@example.invalid", fullName: "S Nine", role: "student", studentNumber: "23127999", facultyId: "120", initialPassword: "Temp-Pass-1" };
    for (const [method, path, body] of [
      ["POST", "/admin/users", { ...create, permissionIds: forbidden }],
      ["PUT", "/admin/users/user-001/permissions", { permissionIds: forbidden, reason: "x" }],
      ["PUT", "/admin/roles/role-student/permissions", { permissionIds: forbidden, reason: "x" }],
    ] as const) {
      const res = await call(method, path, body);
      expect(res.status, `${method} ${path}`).toBe(422);
      expect(res.body.code).toBe("PERMISSION_NOT_ALLOWED_FOR_ROLE");
    }
    expect(codesOf("user-001")).not.toContain("ai.usage.read");
  });

  it("replaces one set: self, stale version and governance are refused", async () => {
    expect((await call("PUT", "/admin/users/user-003/permissions", { permissionIds: [], reason: "x" })).body.code).toBe("SELF_PROTECTION");
    expect((await call("PUT", "/admin/users/user-001/permissions", { permissionIds: [], reason: "x" }, { "If-Match": '"9"' })).status).toBe(412);
    expect((await call("PUT", "/admin/users/user-001/permissions", { permissionIds: [] })).status).toBe(400);
    addAdministrator();
    for (const [method, path, body] of [
      ["PUT", "/admin/users/user-003/permissions", { permissionIds: [], reason: "x" }],
      ["PUT", "/admin/users/user-003/role", { role: "manager", reason: "x" }],
      ["PATCH", "/admin/users/user-003/status", { status: "inactive", reason: "x" }],
      ["POST", "/admin/users/user-003/temporary-password", { reason: "x" }],
      ["PUT", "/admin/users/user-001/role", { role: "administrator", reason: "x" }],
      ["GET", "/admin/roles/role-administrator/default-application", undefined],
    ] as const) {
      const res = await call(method, path, body, {}, "admin2@example.invalid");
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.code).toBe("ADMINISTRATORS_MANAGE_REQUIRED");
    }
  });

  it("keeps the last holder of a protected code (409)", async () => {
    addAdministrator();
    updateDb((db) => {
      (db.userPermissions ??= {})["user-003"] = ["administrators.manage", "users.manage", "roles.manage", "criteria.manage", "reports.view"];
      db.userPermissions["user-900"] = ["audit.read"];
    });
    for (const [method, path, body] of [
      ["PUT", "/admin/users/user-900/permissions", { permissionIds: [], reason: "x" }],
      ["PUT", "/admin/users/user-900/role", { role: "manager", reason: "x" }],
      ["PATCH", "/admin/users/user-900/status", { status: "inactive", reason: "x" }],
    ] as const) {
      const res = await call(method, path, body);
      expect(res.status, `${method} ${path}`).toBe(409);
      expect(res.body.code).toBe("LAST_PERMISSION_HOLDER");
    }
  });

  it("a default change reaches only later accounts; apply changes exactly the listed ones", async () => {
    const before = codesOf("user-002");
    const next = idsOfAccount("user-002").filter((id) => !idsOf("score.adjust").includes(id));
    expect((await call("PUT", "/admin/roles/role-manager/permissions", { permissionIds: next, reason: "Trim" })).status).toBe(200);
    expect(codesOf("user-002")).toEqual(before);
    const preview = await call("GET", "/admin/roles/role-manager/default-application");
    expect(preview.body.data.accounts.map((a: { userId: string; removed: string[] }) => [a.userId, a.removed])).toEqual([["user-002", ["score.adjust"]]]);
    expect((await call("POST", "/admin/roles/role-manager/default-application", { userIds: ["user-001"], reason: "x" })).status).toBe(412);
    const applied = await call("POST", "/admin/roles/role-manager/default-application", { userIds: ["user-002"], reason: "Align" }, { "If-Match": preview.etag! });
    expect(applied.body.data).toEqual({ updated: 1 });
    expect(codesOf("user-002")).not.toContain("score.adjust");
  });

  it("creates with the default or exactly the reviewed set", async () => {
    const body = { email: "m9@example.invalid", fullName: "M Nine", role: "manager", initialPassword: "Temp-Pass-1" };
    const made = await call("POST", "/admin/users", { ...body, permissionIds: idsOf("ai.chat") });
    expect(made.status).toBe(201);
    expect(made.body.data.permissions).toEqual(["ai.chat"]);
    const plain = await call("POST", "/admin/users", { ...body, email: "m10@example.invalid" });
    expect(plain.body.data.permissions).toContain("activity.manage");
  });
});
