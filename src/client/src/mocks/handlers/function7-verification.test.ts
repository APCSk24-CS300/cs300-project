import { expect, it, vi } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const root = "http://localhost:8080/api/v1";
const reviewPath = (id: string) => `/manager/activities/${id}/participation-review`;

function callsAs(userId: string) {
  const token = issueToken(readDb().users.find(user => user.id === userId)!).token;
  return async (path: string, status: number, options: RequestInit = {}) => {
    const headers = new Headers(options.headers);
    headers.set("Authorization", `Bearer ${token}`);
    const response = await fetch(root + path, { ...options, headers });
    const body = await response.json();
    expect(response.status).toBe(status);
    assertMatchesContract(options.method ?? "GET", path, status, body);
    return { body, etag: response.headers.get("ETag")! };
  };
}

const verify = (etag?: string, reason?: string): RequestInit => ({
  method: "POST", body: JSON.stringify(reason ? { reason } : {}),
  headers: { "Content-Type": "application/json", ...(etag ? { "If-Match": etag } : {}) },
});

it("provides a contract-shaped blocked review with the original clock anchor and an eligible workset", async () => {
  updateDb(db => {
    const manager = ensureManager(db);
    manager.links.push("user-002|ACT-DONE");
    manager.activities.find(activity => activity.activityId === "ACT-DONE")!.minAttendedSessions = 1;
    manager.registrations.push({ id: "R200", activityId: "ACT-DONE", userId: "user-001", status: "confirmed",
      registeredAt: 1, queue: null, attended: true });
  });
  const token = issueToken(readDb().users.find(user => user.id === "user-002")!).token;
  const path = "/manager/activities/ACT-DONE/participation-review";
  const res = await fetch(`http://localhost:8080/api/v1${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json();
  expect(res.status).toBe(200);
  assertMatchesContract("GET", path, 200, body);
  expect(res.headers.get("ETag")).toBeTruthy();
  expect(body.data.blockers).toEqual(["SCORING_CONFIGURATION_REQUIRED"]);
  expect(body.data.candidates.items.map((row: { registrationId: string }) => row.registrationId)).toEqual(["200"]);
  expect(Date.parse(body.data.deadlineAt) - Date.parse(body.data.completedAt)).toBe(120 * 3600000);
});

it("verifies the entire revision, preserves existing credit, and returns scoped paged receipts", async () => {
  const call = callsAs("user-002");
  const path = reviewPath("UC21-DEMO-PENDING");
  const reviewed = await call(`${path}?limit=1`, 200);
  expect(reviewed.body.data).toMatchObject({ status: "pending_verification", blockers: [], counts: { outstanding: 3 } });
  expect(reviewed.body.data.candidates.items).toHaveLength(1);
  const filtered = await call(`${path}?q=user-s2`, 200);
  expect(filtered.etag).toBe(reviewed.etag);
  expect(filtered.body.data.candidates.items).toMatchObject([{ registrationId: "7102", existingCredit: "valid" }]);
  await call(`${path}/verify`, 428, verify());
  await call(`${path}/verify`, 412, verify('"old"'));
  const verified = (await call(`${path}/verify`, 200, verify(reviewed.etag))).body.data;
  expect(verified).toMatchObject({ processedCount: 3, awardedCount: 1, alreadyCreditedCount: 1, requalifiedCount: 1, late: false });
  expect(verified.results.items).toEqual([
    expect.objectContaining({ registrationId: "7101", creditOutcome: "awarded" }),
    expect.objectContaining({ registrationId: "7102", creditOutcome: "already_credited" }),
    expect.objectContaining({ registrationId: "7103", participationId: "7303", creditOutcome: "requalified" }),
  ]);
  expect((await call(`${path}/verify`, 200, verify(reviewed.etag))).body.data).toEqual(verified);
  await call(`${path}/verify`, 409, verify(reviewed.etag, "Changed reason"));
  const receipt = `${path}/verifications/${verified.verificationId}`;
  const page = (await call(`${receipt}?limit=1&page=2`, 200)).body.data;
  expect(page.results.items).toEqual([verified.results.items[1]]);
  await callsAs("user-001")(receipt, 403);
  await call(`${reviewPath("UC21-DEMO-OVERDUE")}/verifications/${verified.verificationId}`, 404);
  await call(`${reviewPath("ACT-OTHER")}/verify`, 404, verify(reviewed.etag));
  expect((await call(path, 200)).body.data).toMatchObject({ status: "verified", deadlineAt: verified.deadlineAt,
    counts: { verified: 3, outstanding: 0 } });
});

it("verifies only supplemental work after the original deadline and enforces mock configuration blockers", async () => {
  const call = callsAs("user-002");
  const path = reviewPath("UC21-DEMO-OVERDUE");
  const { body: { data: before }, etag } = await call(path, 200);
  expect(before).toMatchObject({ status: "overdue", counts: { verified: 1, outstanding: 1 } });
  const prior = readDb().manager!.registrations.find(row => row.id === "R7111");
  const receipt = (await call(`${path}/verify`, 200, verify(etag))).body.data;
  expect(receipt).toMatchObject({ late: true, deadlineAt: before.deadlineAt, processedCount: 1 });
  expect(receipt.results.items.map((row: { registrationId: string }) => row.registrationId)).toEqual(["7112"]);
  expect(readDb().manager!.registrations.find(row => row.id === "R7111")).toEqual(prior);
  const after = (await call(path, 200)).body.data;
  expect(after).toMatchObject({ completedAt: before.completedAt, deadlineAt: before.deadlineAt,
    status: "verified", counts: { verified: 2, outstanding: 0 } });
  const blocked = reviewPath("UC21-DEMO-BLOCKED");
  const blockedReview = await call(blocked, 200);
  expect(blockedReview.body.data.blockers).toEqual(["SCORING_CONFIGURATION_REQUIRED"]);
  expect((await call(`${blocked}/verify`, 409, verify(blockedReview.etag))).body.code).toBe("SCORING_CONFIGURATION_REQUIRED");
  expect((await call(blocked, 200)).body.data.counts.outstanding).toBe(1);
});

it("keeps equality pending and marks a later confirmation late without changing the reviewed deadline", async () => {
  const activityId = "UC21-DEMO-PENDING";
  const fixture = readDb().manager!.verificationDemo![activityId];
  const deadline = Date.parse(fixture.completedAt) + 120 * 3600000;
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(deadline);
    const call = callsAs("user-002");
    const path = reviewPath(activityId);
    const equality = await call(path, 200);
    expect(equality.body.data.status).toBe("pending_verification");
    vi.setSystemTime(deadline + 1);
    const overdue = await call(path, 200);
    expect(overdue.body.data.status).toBe("overdue");
    expect(overdue.etag).toBe(equality.etag);
    expect((await call(`${path}/verify`, 200, verify(equality.etag))).body.data).toMatchObject({ late: true,
      deadlineAt: new Date(deadline).toISOString() });
  } finally {
    vi.useRealTimers();
  }
});
