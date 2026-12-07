import { describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { apiUrl } from "@/mocks/utils/shape";
import { assertMatchesContract } from "../../../tests/contract";

const M1 = "manager1@example.invalid";

async function call(method: string, path: string, email: string, body?: unknown, version?: number) {
  const user = readDb().users.find((u) => u.email === email)!;
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${issueToken(user).token}`, "Content-Type": "application/json", ...(version ? { "If-Match": `"${version}"` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const parsed = await res.json();
  assertMatchesContract(method, path, res.status, parsed);
  return { status: res.status, body: parsed };
}

describe("history mock, same rules as the server (spec 007 D-099, D-100)", () => {
  it("the writes record rows; a faculty change of a club activity is marked, a change of the own organization is not", async () => {
    updateDb((db) => {
      const m = ensureManager(db);
      m.activities.push({ ...structuredClone(m.activities.find((a) => a.activityId === "ACT-1")!), activityId: "ACT-CLUB", organizationId: "3" });
      m.links.push("user-002|ACT-CLUB");
    });
    expect((await call("PATCH", "/manager/activities/ACT-CLUB", M1, { title: "By the faculty" }, 1)).status).toBe(200);
    expect((await call("POST", "/manager/activities/ACT-CLUB/announcements", M1, { title: "Hello", message: "Body" })).status).toBe(201);
    expect((await call("POST", "/manager/activities/ACT-CLUB/transitions", M1, { to: "cancelled" }, 2)).status).toBe(200);
    expect((await call("PATCH", "/manager/activities/ACT-1", M1, { title: "Own edit" }, 1)).status).toBe(200);

    const clubRows = (await call("GET", "/manager/activities/ACT-CLUB/history", M1)).body.data.items;
    expect(clubRows.map((r: { action: string; actorScope: string | null }) => [r.action, r.actorScope])).toEqual([
      ["activity.transition", "faculty"],
      ["announcement.publish", "faculty"],
      ["activity.update", "faculty"],
    ]);
    expect(clubRows[2].changes).toEqual([{ field: "title", before: "Open Day", after: "By the faculty" }]);
    const own = (await call("GET", "/manager/activities/ACT-1/history", M1)).body.data.items;
    expect(own[0].actorScope).toBeNull();
  });

  it("outside the scope is 404, a bad page is 400, a student is 403", async () => {
    expect((await call("GET", "/manager/activities/ACT-OTHER/history", M1)).status).toBe(404);
    expect((await call("GET", "/manager/activities/ACT-1/history?limit=0", M1)).status).toBe(400);
    expect((await call("GET", "/manager/activities/ACT-1/history", "student1@example.invalid")).status).toBe(403);
  });
});
