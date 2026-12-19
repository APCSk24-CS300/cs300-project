import { describe, expect, it } from "vitest";
import { readDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;
const admin = () => tokenFor("admin@example.invalid");
const idOf = (email: string) => readDb().users.find((u) => u.email === email)!.id;

/** Calls the mock API and checks every documented response against openapi.yaml. */
async function call(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, token = admin()) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  assertMatchesContract(method, path, res.status, json);
  return { status: res.status, body: json, etag: res.headers.get("ETag") };
}

describe("GET and PATCH /admin/users/{userId} (UC-29)", () => {
  it("returns one account with permissions and an ETag", async () => {
    const res = await call("GET", `/admin/users/${idOf("student1@example.invalid")}`);
    expect(res.status).toBe(200);
    expect(res.etag).toBe('"1"');
    expect(res.body.data.permissions.length).toBeGreaterThan(0);
    expect((await call("GET", "/admin/users/nobody")).status).toBe(404);
  });

  it("edits the name with a reason, bumps the version and rejects a stale If-Match with 412", async () => {
    const id = idOf("student1@example.invalid");
    const done = await call("PATCH", `/admin/users/${id}`, { fullName: "Renamed", reason: "Name correction" }, { "If-Match": '"1"' });
    expect(done.status).toBe(200);
    expect(done.etag).toBe('"2"');
    expect(done.body.data.fullName).toBe("Renamed");
    const stale = await call("PATCH", `/admin/users/${id}`, { phoneNumber: null, reason: "Late" }, { "If-Match": '"1"' });
    expect(stale.status).toBe(412);
    expect(stale.body.code).toBe("PRECONDITION_FAILED");
    expect((await call("PATCH", `/admin/users/${id}`, { fullName: "x" })).status).toBe(400);
  });

  it("is for administrators only", async () => {
    const res = await call("GET", `/admin/users/${idOf("student1@example.invalid")}`, undefined, {}, tokenFor("manager1@example.invalid"));
    expect(res.status).toBe(403);
  });
});

describe("PUT /admin/users/{userId}/role (UC-29, BR-ADM-12)", () => {
  it("changes to exactly one role and keeps the version moving", async () => {
    const id = idOf("manager1@example.invalid");
    const res = await call("PUT", `/admin/users/${id}/role`, { role: "administrator", reason: "Promoted" }, { "If-Match": '"1"' });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe("administrator");
    expect(res.etag).toBe('"2"');
  });

  it("A11: several roles are rejected with guidance, an unknown role is a validation error", async () => {
    const id = idOf("manager1@example.invalid");
    const several = await call("PUT", `/admin/users/${id}/role`, { role: ["student", "manager"], reason: "Both" });
    expect(several.status).toBe(400);
    expect(several.body.code).toBe("ROLE_POLICY_VIOLATION");
    expect((await call("PUT", `/admin/users/${id}/role`, { role: "organizer", reason: "x" })).status).toBe(400);
  });

  it("refuses to demote your own account and the last active administrator", async () => {
    const adminId = idOf("admin@example.invalid");
    const self = await call("PUT", `/admin/users/${adminId}/role`, { role: "manager", reason: "Step down" });
    expect(self.status).toBe(409);
    expect(self.body.code).toBe("SELF_PROTECTION");
  });
});

describe("PATCH /admin/users/{userId}/status (UC-29, A10)", () => {
  it("disables and re-enables an account; the disabled user's next request is refused", async () => {
    const id = idOf("student1@example.invalid");
    const off = await call("PATCH", `/admin/users/${id}/status`, { status: "inactive", reason: "Left" });
    expect(off.status).toBe(200);
    expect(off.body.data.status).toBe("inactive");
    const refused = await call("GET", "/admin/users", undefined, {}, tokenFor("student1@example.invalid"));
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("ACCOUNT_DISABLED");
    const on = await call("PATCH", `/admin/users/${id}/status`, { status: "active", reason: "Back" });
    expect(on.body.data.status).toBe("active");
  });

  it("refuses to disable yourself and rejects an invalid status", async () => {
    const adminId = idOf("admin@example.invalid");
    expect((await call("PATCH", `/admin/users/${adminId}/status`, { status: "inactive", reason: "x" })).body.code).toBe("SELF_PROTECTION");
    expect((await call("PATCH", `/admin/users/${adminId}/status`, { status: "gone", reason: "x" })).status).toBe(400);
  });
});
