import { describe, expect, it } from "vitest";
import { readDb, updateDb } from "@/mocks/db/store";
import { ensureManager } from "@/mocks/db/manager-activities";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const base = "http://localhost:8080/api/v1";
const roster = "/manager/activities/ACT-2/sessions/s-ACT-2/attendance";

async function call(method: string, path: string, status: number, data?: unknown, etag?: string, manager = true) {
  const user = readDb().users.find(user => user.id === (manager ? "user-002" : "user-001"))!;
  const headers = new Headers({ Authorization: `Bearer ${issueToken(user).token}` });
  if (etag) headers.set("If-Match", etag);
  if (data !== undefined && !(data instanceof FormData)) headers.set("Content-Type", "application/json");
  const result = await fetch(base + path, { method, headers, body: data instanceof FormData ? data : JSON.stringify(data) });
  const body = await result.json();
  expect(result.status, JSON.stringify(body)).toBe(status);
  assertMatchesContract(method, path, result.status, body);
  return { headers: result.headers, body, etag: result.headers.get("ETag") ?? undefined };
}

describe("Function 7 mock attendance contract", () => {
  it("mirrors scope, unavailable evidence, CSV repairs, all precondition outcomes and replay", async () => {
    await call("GET", roster, 403, undefined, undefined, false);
    const blocked = await call("GET", "/manager/activities/ACT-RESTRICTED/sessions/s-ACT-RESTRICTED/attendance", 200);
    expect(blocked.body.data.evidenceStatus).toBe("unavailable");
    const data = (await call("GET", roster, 200)).body.data;
    const row = data.roster.items[0];
    const upload = new FormData();
    upload.set("file", new File([`studentNumber,attendanceState,sessionId\n${row.studentNumber},attended,wrong\n`], "rows.csv"));
    await call("POST", `${roster}/previews`, 400, upload);
    upload.set("intent", "record");
    const csv = await call("POST", `${roster}/previews`, 201, upload);
    const path = `/manager/attendance-previews/${csv.body.data.previewId}`;
    expect(csv.headers.get("Location")).toBe(`/api/v1${path}`);
    expect(csv.body.data.rows.items[0].issues[0].code).toBe("SESSION_MISMATCH");
    const request = { rowIds: ["1"] };
    await call("POST", `${path}/confirm`, 428, request);
    const repair = await call("PATCH", path, 200, {
      edits: [{ rowId: "1", registrationId: row.registrationId, attendanceState: "attended" }],
    }, csv.etag);
    await call("POST", `${path}/confirm`, 412, request, csv.etag);
    const other = await call("POST", `${roster}/previews`, 201, {
      intent: "record", rows: [{ registrationId: row.registrationId, attendanceState: "absent" }],
    });
    const saved = await call("POST", `${path}/confirm`, 200, request, repair.etag);
    expect((await call("POST", `${path}/confirm`, 200, request, repair.etag)).body).toEqual(saved.body);
    const stale = await call("POST", `/manager/attendance-previews/${other.body.data.previewId}/confirm`, 409, request, other.etag);
    expect(stale.body.code).toBe("STALE_PREVIEW");
  });

  it("requires a fresh review after an activity transition and rejects ambiguous identifiers", async () => {
    const registration = (await call("GET", roster, 200)).body.data.roster.items[0];
    const row = { registrationId: registration.registrationId, attendanceState: "absent" };
    await call("POST", `${roster}/previews`, 400, { intent: "record", rows: [{ ...row, studentNumber: "other" }] });
    const before = await call("POST", `${roster}/previews`, 201, { intent: "record", rows: [row] });
    const path = `/manager/attendance-previews/${before.body.data.previewId}`;
    await call("PATCH", path, 400, { edits: [{ rowId: "1", ...row, studentNumber: "other" }] }, before.etag);
    updateDb(db => {
      const activity = ensureManager(db).activities.find(item => item.activityId === "ACT-2")!;
      activity.status = "completed";
      activity.version++;
    });
    const stale = await call("POST", `${path}/confirm`, 409, { rowIds: ["1"] }, before.etag);
    expect(stale.body.code).toBe("STALE_PREVIEW");
    const fresh = await call("POST", `${roster}/previews`, 201, { intent: "record", rows: [row] });
    await call("POST", `/manager/attendance-previews/${fresh.body.data.previewId}/confirm`, 200, { rowIds: ["1"] }, fresh.etag);
  });
});
