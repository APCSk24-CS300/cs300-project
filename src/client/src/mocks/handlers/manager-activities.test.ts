import { describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

/** Two more managers (D-005): m2 is in organization 1 but not linked to ACT-1, m3 has neither link. */
function addManagers() {
  updateDb((db) => {
    const manager1 = db.users.find((u) => u.email === "manager1@example.invalid")!;
    db.users.push({ ...manager1, id: "user-m2", email: "m2@example.invalid" }, { ...manager1, id: "user-m3", email: "m3@example.invalid" });
    ensureManager(db).members.push({ userId: "user-m2", organizationId: "1", scopeLevel: "faculty" });
  });
}

async function call(method: string, path: string, email: string | null, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(email ? { Authorization: `Bearer ${tokenFor(email)}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  assertMatchesContract(method, path, res.status, json);
  return { status: res.status, body: json, etag: res.headers.get("ETag") };
}
const M1 = "manager1@example.invalid";
const write = (method: string, path: string, email: string, body: unknown, version: number) => call(method, path, email, body, { "If-Match": `"${version}"` });
const SESSION = (day: number) => ({ startsAt: `2026-12-${day}T09:00:00+07:00`, endsAt: `2026-12-${day}T12:00:00+07:00`, accessMode: "offline", location: "Hall B" });
const PUBLISHABLE = {
  description: "Workshop", categoryId: "1", semesterId: "20261", scoringSemesterId: "20261", registrationOpensAt: "2026-12-01T08:00:00+07:00",
  registrationClosesAt: "2026-12-10T08:00:00+07:00", sessions: [SESSION(20)],
};

describe("manager activities mock (UC-18), same rules as the server", () => {
  it("access: 401, administrators and students are refused, and the list is scoped to the manager's organizations", async () => {
    expect((await call("GET", "/manager/activities", null)).status).toBe(401);
    expect((await call("GET", "/manager/activities", "student1@example.invalid")).status).toBe(403);
    expect((await call("GET", "/manager/activities", "admin@example.invalid")).status).toBe(403);
    const list = await call("GET", "/manager/activities?limit=100", M1);
    const ids = list.body.data.items.map((a: { activityId: string }) => a.activityId);
    expect(ids).toContain("ACT-1");
    expect(ids).not.toContain("ACT-OTHER");
    expect(list.body.data.items.find((a: { activityId: string }) => a.activityId === "ACT-DONE").canManage).toBe(false);
    expect((await call("GET", "/manager/activities?status=bogus", M1)).status).toBe(400);
  });

  it("create: a draft with only a title and an organization, the creator is linked, the deadline is calculated", async () => {
    const draft = await call("POST", "/manager/activities", M1, { title: "  Seminar ", organizationId: "1" });
    expect(draft.status).toBe(201);
    expect(draft.body.data).toMatchObject({ status: "draft", title: "Seminar", canManage: true, cancellationDeadline: null, categoryId: null });
    const withSession = await call("POST", "/manager/activities", M1, { title: "Timed", organizationId: "1", capacity: null, sessions: [SESSION(20)] });
    expect(withSession.body.data.capacity).toBeNull();
    expect(Date.parse(withSession.body.data.cancellationDeadline)).toBe(Date.parse("2026-12-17T09:00:00+07:00"));
    expect((await call("GET", `/activities/${draft.body.data.activityId}`, "student1@example.invalid")).status).toBe(404);
  });

  it("create: errors name every field, the deadline cannot be sent, another department is refused", async () => {
    const bad = await call("POST", "/manager/activities", M1, { title: " ", organizationId: "1", capacity: 0, cancellationDeadline: "2026-12-01T00:00:00Z" });
    expect(bad.status).toBe(400);
    expect(bad.body.errors.map((e: { field: string }) => e.field).sort()).toEqual(["cancellationDeadline", "capacity", "title"]);
    expect((await call("POST", "/manager/activities", M1, { title: "x", organizationId: "2" })).status).toBe(403);
  });

  it("edit: If-Match is required (428), a stale version returns the latest (412), scope gives 403 and 404", async () => {
    addManagers();
    expect((await call("PATCH", "/manager/activities/ACT-DRAFT", M1, { title: "x" })).status).toBe(428);
    const first = await write("PATCH", "/manager/activities/ACT-DRAFT", M1, { title: "Renamed" }, 1);
    expect(first.status).toBe(200);
    expect(first.etag).toBe('"2"');
    const stale = await write("PATCH", "/manager/activities/ACT-DRAFT", M1, { title: "Overwrite" }, 1);
    expect(stale.status).toBe(412);
    expect(stale.body.current.title).toBe("Renamed");
    expect((await write("PATCH", "/manager/activities/ACT-1", "m2@example.invalid", { title: "x" }, 1)).status).toBe(403);
    expect((await write("PATCH", "/manager/activities/ACT-1", "m3@example.invalid", { title: "x" }, 1)).status).toBe(404);
    expect((await write("PATCH", "/manager/activities/ACT-1", M1, { organizationId: "2" }, 1)).status).toBe(400);
    expect((await call("GET", "/manager/activities/ACT-1", "m2@example.invalid")).body.data.canManage).toBe(false);
  });

  it("capacity below the confirmed count needs confirmation; the excess move to the front of the waiting list and are noticed", async () => {
    const ask = await write("PATCH", "/manager/activities/ACT-1", M1, { capacity: 1 }, 1);
    expect(ask.status).toBe(409);
    expect(ask.body).toMatchObject({ code: "CAPACITY_CONFIRMATION_REQUIRED", confirmedCount: 3, excessCount: 2 });
    const done = await write("PATCH", "/manager/activities/ACT-1", M1, { capacity: 1, confirmCapacityReduction: true }, 1);
    expect(done.status).toBe(200);
    expect(done.body.data.confirmedCount).toBe(1);
    expect(done.body.data.notifications).toMatchObject({ status: "queued", recipientCount: 2 });
    const manager = readDb().manager!;
    expect(manager.notices.filter((n) => n.type === "activity_capacity_waitlisted").map((n) => n.userId).sort()).toEqual(["user-s2", "user-s3"]);
  });

  it("with the waiting list off the excess are cancelled (D-016); a start-only schedule change recalculates the deadline", async () => {
    await write("PATCH", "/manager/activities/ACT-2", M1, { capacity: 1, confirmCapacityReduction: true }, 1);
    expect(readDb().manager!.registrations.filter((r) => r.activityId === "ACT-2" && r.status === "cancelled")).toHaveLength(1);
    const moved = await write("PATCH", "/manager/activities/ACT-1", M1, { sessions: [{ ...SESSION(22), sessionId: "s-ACT-1" }] }, 1);
    expect(Date.parse(moved.body.data.cancellationDeadline)).toBe(Date.parse("2026-12-19T09:00:00+07:00"));
    expect(readDb().manager!.notices.filter((n) => n.type === "activity_schedule_changed")).toHaveLength(4);
  });

  it("publish refuses an incomplete draft with the reasons, then publishes a complete one that students can read", async () => {
    const refused = await write("POST", "/manager/activities/ACT-DRAFT/publish", M1, undefined, 1);
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe("NOT_PUBLISHABLE");
    expect(ensureManager(readDb()).activities.find((a) => a.activityId === "ACT-DRAFT")!.status).toBe("draft");
    expect((await write("PATCH", "/manager/activities/ACT-DRAFT", M1, PUBLISHABLE, 1)).status).toBe(200);
    expect((await call("GET", "/activities/ACT-DRAFT", "student1@example.invalid")).status).toBe(404);
    const done = await write("POST", "/manager/activities/ACT-DRAFT/publish", M1, { semesterId: '1', policyKey: 'fixture', interpretationRevision: 'v1', packageDigest: 'a'.repeat(64), mode: 'participation_only', publicationRef: 'fixture-1', reason: 'Test publication' }, 2);
    expect(done.body.data.status).toBe("published");
    expect((await call("GET", "/activities/ACT-DRAFT", "student1@example.invalid")).status).toBe(200);
  });

  it("transitions follow BR-ACT-06 and closed states are final", async () => {
    const t = (id: string, to: string, v: number) => write("POST", `/manager/activities/${id}/transitions`, M1, { to }, v);
    const bad = await t("ACT-DRAFT", "ongoing", 1);
    expect(bad.status).toBe(409);
    expect(bad.body).toMatchObject({ code: "INVALID_TRANSITION", allowed: ["published", "cancelled"] });
    expect((await t("ACT-1", "draft", 1)).status).toBe(400);
    expect((await t("ACT-1", "ongoing", 1)).body.data.status).toBe("ongoing");
    expect((await t("ACT-1", "completed", 2)).body.data.status).toBe("completed");
    expect((await t("ACT-1", "cancelled", 3)).body.code).toBe("ACTIVITY_CLOSED");
    const cancelled = await t("ACT-2", "cancelled", 1);
    expect(cancelled.body.data.notifications.status).toBe("queued");
  });

  it("student read: eligibility by faculty and enrollment year, never a draft, 404 for unknown ids", async () => {
    expect((await call("GET", "/activities/ACT-1", "student1@example.invalid")).status).toBe(200);
    expect((await call("GET", "/activities/ACT-RESTRICTED", "student1@example.invalid")).status).toBe(200);
    expect((await call("GET", "/activities/ACT-RESTRICTED", M1)).status).toBe(404);
    expect((await call("GET", "/activities/ACT-DRAFT", "student1@example.invalid")).status).toBe(404);
    expect((await call("GET", "/activities/NOPE", "student1@example.invalid")).status).toBe(404);
    expect((await call("GET", "/activities/ACT-1", null)).status).toBe(401);
  });

  it("lookups: own organizations and the faculty list", async () => {
    addManagers();
    expect((await call("GET", "/manager/organizations", M1)).body.data.items.map((o: { organizationId: string }) => o.organizationId)).toEqual(["1"]);
    expect((await call("GET", "/manager/organizations", "m3@example.invalid")).body.data.items).toEqual([]);
    expect((await call("GET", "/manager/faculties", M1)).body.data.items.length).toBeGreaterThan(0);
    expect((await call("GET", "/manager/categories", M1)).body.data.items.map((c: { categoryId: string }) => c.categoryId)).toEqual(["1", "2"]);
    expect((await call("GET", "/manager/semesters", M1)).body.data.items[0].semesterId).toBe("20262");
    expect((await call("GET", "/manager/categories", "student1@example.invalid")).status).toBe(403);
  });
  it("scope by the organization tree (D-055): club, faculty and office managers, like the server", async () => {
    updateDb((db) => {
      const manager1 = db.users.find((u) => u.email === "manager1@example.invalid")!;
      const m = ensureManager(db);
      for (const [id, org, level] of [["user-mc", "3", "club"], ["user-mf", "1", "faculty"], ["user-mo", "4", "office"]] as const) {
        db.users.push({ ...manager1, id, email: `${id}@example.invalid` });
        m.members.push({ userId: id, organizationId: org, scopeLevel: level });
      }
      m.activities.push({ ...m.activities.find((a) => a.activityId === "ACT-1")!, activityId: "ACT-CLUB", organizationId: "3", title: "Old Debate meetup" });
    });
    const MC = "user-mc@example.invalid", MF = "user-mf@example.invalid", MO = "user-mo@example.invalid";
    const ids = async (email: string) => (await call("GET", "/manager/activities?limit=100", email)).body.data.items.map((a: { activityId: string }) => a.activityId);
    expect(await ids(MC)).toEqual(["ACT-CLUB"]);
    expect(await ids(MF)).toContain("ACT-CLUB");
    expect(await ids(MF)).not.toContain("ACT-OTHER");
    expect(await ids(MO)).toEqual(expect.arrayContaining(["ACT-1", "ACT-OTHER", "ACT-CLUB"]));
    expect((await call("GET", "/manager/activities/ACT-1", MC)).status).toBe(404);
    expect((await call("GET", "/manager/activities/ACT-CLUB", MF)).status).toBe(200);
    expect((await write("PATCH", "/manager/activities/ACT-CLUB", MF, { title: "x" }, 1)).status).toBe(403);
    expect((await write("PATCH", "/manager/activities/ACT-CLUB", MO, { title: "By office" }, 1)).status).toBe(200);
    expect((await call("GET", "/manager/activities/ACT-OTHER", MO)).body.data.canManage).toBe(true);
    expect((await call("POST", "/manager/activities", MC, { title: "No", organizationId: "1" })).status).toBe(403);
    const org = (email: string) => call("GET", "/manager/reports/activities?scope=department&organizationId=1&from=2026-12-01&to=2026-12-31", email);
    expect((await org(MF)).body.data.breakdown.map((b: { activityId: string }) => b.activityId)).toContain("ACT-CLUB");
    expect((await org(MC)).status).toBe(403);
  });
});
