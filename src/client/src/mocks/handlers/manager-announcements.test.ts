import { describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;
const M1 = "manager1@example.invalid";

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
const publish = (id: string, email: string, body: unknown) => call("POST", `/manager/activities/${id}/announcements`, email, body);

function addManagers() {
  updateDb((db) => {
    const manager1 = db.users.find((u) => u.email === M1)!;
    db.users.push({ ...manager1, id: "user-m2", email: "m2@example.invalid" }, { ...manager1, id: "user-m3", email: "m3@example.invalid" });
    ensureManager(db).members.push({ userId: "user-m2", organizationId: "1", scopeLevel: "faculty" });
  });
}

describe("announcements mock (UC-19), same rules as the server", () => {
  it("publish stores the announcement, lists it newest first, embeds it for students and creates one notice per distinct person", async () => {
    const out = await publish("ACT-1", M1, { title: "  Room changed ", message: "Hall B" });
    expect(out.status).toBe(201);
    expect(out.body.data.notifications).toEqual({ status: "queued", recipientCount: 4 });
    await publish("ACT-1", M1, { title: "Second", message: "later" });
    expect((await call("GET", "/manager/activities/ACT-1/announcements", M1)).body.data.items.map((a: { title: string }) => a.title)).toEqual(["Second", "Room changed"]);
    expect((await call("GET", "/activities/ACT-1", "student1@example.invalid")).body.data.announcements.map((a: { title: string }) => a.title)).toEqual(["Second", "Room changed"]);
    expect(readDb().manager!.notices.filter((n) => n.announcementId === "1")).toHaveLength(4);
  });

  it("validation: every error is named and nothing is stored", async () => {
    const out = await publish("ACT-1", M1, { title: "  ", message: "", pinned: true });
    expect(out.status).toBe(400);
    expect(out.body.errors.map((e: { field: string }) => e.field).sort()).toEqual(["message", "pinned", "title"]);
    expect(ensureManager(readDb()).announcements).toHaveLength(0);
  });

  it("only published or ongoing activities accept announcements", async () => {
    const out = await publish("ACT-DRAFT", M1, { title: "a", message: "b" });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe("ACTIVITY_UNAVAILABLE");
  });

  it("scope: not linked is 403, not a member is 404; students and administrators are refused", async () => {
    addManagers();
    expect((await publish("ACT-1", "m2@example.invalid", { title: "a", message: "b" })).status).toBe(403);
    expect((await publish("ACT-1", "m3@example.invalid", { title: "a", message: "b" })).status).toBe(404);
    expect((await call("GET", "/manager/activities/ACT-1/announcements", "m3@example.invalid")).status).toBe(404);
    expect((await publish("ACT-1", "student1@example.invalid", { title: "a", message: "b" })).status).toBe(403);
    expect((await publish("ACT-1", "admin@example.invalid", { title: "a", message: "b" })).status).toBe(403);
    expect((await call("POST", "/manager/activities/ACT-1/announcements", null, { title: "a", message: "b" })).status).toBe(401);
    expect(ensureManager(readDb()).announcements).toHaveLength(0);
  });

  it("a notice failure keeps the announcement; the retry creates each notice once", async () => {
    updateDb((db) => {
      (ensureManager(db) as { failNotices?: boolean }).failNotices = true;
    });
    const out = await publish("ACT-1", M1, { title: "Important", message: "Read" });
    expect(out.body.data.notifications.status).toBe("failed");
    expect(readDb().manager!.announcements).toHaveLength(1);
    updateDb((db) => {
      (ensureManager(db) as { failNotices?: boolean }).failNotices = false;
    });
    const id = out.body.data.announcement.announcementId;
    expect((await call("POST", `/manager/activities/ACT-1/announcements/${id}/notifications/retry`, M1)).body.data).toEqual({ status: "queued", recipientCount: 4 });
    await call("POST", `/manager/activities/ACT-1/announcements/${id}/notifications/retry`, M1);
    expect(readDb().manager!.notices).toHaveLength(4);
    expect((await call("POST", "/manager/activities/ACT-1/announcements/99/notifications/retry", M1)).status).toBe(404);
  });

  it("the list is paged and validated", async () => {
    for (let i = 0; i < 3; i++) await publish("ACT-1", M1, { title: `n${i}`, message: "m" });
    const page = await call("GET", "/manager/activities/ACT-1/announcements?limit=2&page=2", M1);
    expect(page.body.data.items).toHaveLength(1);
    expect(page.body.data.pagination.totalPages).toBe(2);
    expect((await call("GET", "/manager/activities/ACT-1/announcements?page=0", M1)).status).toBe(400);
  });
});
