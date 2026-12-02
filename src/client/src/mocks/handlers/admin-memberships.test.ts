import { beforeEach, describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;
const ADMIN = "admin@example.invalid";
const NEW_MANAGER = "newmanager@example.invalid";

async function call(method: string, path: string, email: string | null, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(email ? { Authorization: `Bearer ${tokenFor(email)}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  assertMatchesContract(method, path, res.status, json);
  return { status: res.status, body: json };
}
const assign = (org: string, level: string, extra: object = {}) => ({ userId: "user-new", responsibility: "Runs the activities", startsAt: "2026-12-01T08:00:00+07:00", scopeLevel: level, ...extra });
const END = { endsAt: "2026-12-02T08:00:00+07:00", reason: "Left the club" };
const scope = async () => (await call("GET", "/manager/organizations", NEW_MANAGER)).body.data.items.map((o: { organizationId: string }) => o.organizationId);

beforeEach(() => {
  updateDb((db) => {
    const manager1 = db.users.find((u) => u.email === "manager1@example.invalid")!;
    db.users.push({ ...manager1, id: "user-new", email: NEW_MANAGER, fullName: "New Manager" });
    ensureManager(db);
  });
});

describe("organization memberships (UC-29, spec 007)", () => {
  it("are administrator only", async () => {
    for (const [method, path, body] of [["GET", "/admin/organizations/1/members", undefined], ["POST", "/admin/organizations/1/members", assign("1", "faculty")], ["PATCH", "/admin/organizations/1/members/m-1", END]] as const) {
      expect((await call(method, path, null, body)).status, `${method} no token`).toBe(401);
      expect((await call(method, path, "student1@example.invalid", body)).status, `${method} student`).toBe(403);
      expect((await call(method, path, "manager1@example.invalid", body)).status, `${method} manager`).toBe(403);
    }
  });

  it("assign: 201, and the manager has the scope on the next request, like the server", async () => {
    expect(await scope()).toEqual([]);
    const res = await call("POST", "/admin/organizations/2/members", ADMIN, assign("2", "club"));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ userId: "user-new", userFullName: "New Manager", scopeLevel: "club", isActive: true, organization: { id: "2", parentOrganizationId: "4" } });
    expect(await scope()).toEqual(["2"]);
    expect((await call("POST", "/admin/organizations/1/members", ADMIN, assign("1", "faculty"))).status).toBe(201);
    expect(await scope()).toEqual(["2", "1"]); // by name; the inactive Old Debate Club below the faculty is not offered
  });

  it("a scope level that does not match the organization type is 400 on scopeLevel; a student, an unknown account and a duplicate are refused", async () => {
    for (const [org, level] of [["2", "faculty"], ["2", "office"], ["1", "club"], ["4", "club"], ["4", "faculty"]]) {
      const res = await call("POST", `/admin/organizations/${org}/members`, ADMIN, assign(org, level));
      expect(res.status, `${org} ${level}`).toBe(400);
      expect(res.body.errors[0].field).toBe("scopeLevel");
    }
    expect((await call("POST", "/admin/organizations/2/members", ADMIN, assign("2", "club", { userId: "user-001" }))).body.code).toBe("ROLE_POLICY_VIOLATION");
    expect((await call("POST", "/admin/organizations/2/members", ADMIN, assign("2", "club", { userId: "nobody" }))).body.errors[0].field).toBe("userId");
    expect((await call("POST", "/admin/organizations/99/members", ADMIN, assign("99", "club"))).status).toBe(404);
    expect((await call("POST", "/admin/organizations/2/members", ADMIN, { userId: "", responsibility: "", startsAt: "x", scopeLevel: "all" })).body.errors).toHaveLength(4);
    expect((await call("POST", "/admin/organizations/2/members", ADMIN, assign("2", "club"))).status).toBe(201);
    expect((await call("POST", "/admin/organizations/2/members", ADMIN, assign("2", "club"))).status).toBe(409);
  });

  it("list: active first, includeEnded adds history; end: 200, the scope is gone, a second end is 409", async () => {
    const id = (await call("POST", "/admin/organizations/2/members", ADMIN, assign("2", "club"))).body.data.membershipId;
    expect((await call("GET", "/admin/organizations/2/members", ADMIN)).body.data.items.map((m: { userId: string }) => m.userId)).toEqual(["user-new"]);
    expect((await call("PATCH", `/admin/organizations/1/members/${id}`, ADMIN, END)).status).toBe(404);
    expect((await call("PATCH", `/admin/organizations/2/members/${id}`, ADMIN, { endsAt: "2026-11-01T00:00:00Z", reason: "x" })).status).toBe(400);
    expect((await call("PATCH", `/admin/organizations/2/members/${id}`, ADMIN, END)).status).toBe(200);
    expect(await scope()).toEqual([]);
    expect((await call("PATCH", `/admin/organizations/2/members/${id}`, ADMIN, END)).body.code).toBe("INVALID_STATE");
    expect((await call("GET", "/admin/organizations/2/members", ADMIN)).body.data.items).toEqual([]);
    const all = await call("GET", "/admin/organizations/2/members?includeEnded=true", ADMIN);
    expect(all.body.data.items.map((m: { isActive: boolean }) => m.isActive)).toEqual([false]);
    expect((await call("GET", "/admin/organizations/99/members", ADMIN)).status).toBe(404);
    expect((await call("GET", "/admin/organizations/2/members?includeEnded=maybe", ADMIN)).status).toBe(400);
  });

  it("the seed manager is a faculty manager of the faculty, and the lookup shows each organization's parent", async () => {
    const list = await call("GET", "/admin/organizations/1/members", ADMIN);
    expect(list.body.data.items[0]).toMatchObject({ userId: "user-002", scopeLevel: "faculty" });
    const orgs = await call("GET", "/admin/organizations", ADMIN);
    expect(Object.fromEntries(orgs.body.data.items.map((o: { id: string; parentOrganizationId: string | null }) => [o.id, o.parentOrganizationId]))).toEqual({ "1": "4", "2": "4", "3": "1", "4": null });
  });
});
