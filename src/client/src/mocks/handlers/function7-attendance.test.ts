import { describe, expect, it } from "vitest";
import { readDb } from "@/mocks/db/store";
import { resetAttendanceListMock } from "./function7-attendance-lists";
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

describe("Function 7 attendance contract after writer cutover", () => {
  it("maps recorded and missing attendance to the three roster states", async () => {
    const recorded = (await call("GET", "/manager/activities/ACT-1/sessions/s-ACT-1/attendance", 200)).body.data;
    expect(recorded.roster.items.map((row: { attendanceState: string }) => row.attendanceState).sort())
      .toEqual(["absent", "attended", "attended"]);
    const unrecorded = (await call("GET", roster, 200)).body.data;
    expect(unrecorded.roster.items.map((row: { attendanceState: string }) => row.attendanceState))
      .toEqual(["no_information", "no_information"]);
  });

  it("retains scoped legacy roster reads but rejects retired writers without changing attendance", async () => {
    await call("GET", roster, 403, undefined, undefined, false);
    const blocked = await call("GET", "/manager/activities/ACT-RESTRICTED/sessions/s-ACT-RESTRICTED/attendance", 200);
    expect(blocked.body.data.evidenceStatus).toBe("unavailable");
    const before = (await call("GET", roster, 200)).body.data;
    const row = before.roster.items[0];
    const rejected = await call("POST", `${roster}/previews`, 409, {
      intent: "record", rows: [{ registrationId: row.registrationId, attendanceState: "attended" }],
    });
    expect(rejected.body.code).toBe("INVALID_STATE");
    const upload = new FormData();
    upload.set("file", new File([`studentNumber,attendanceState\n${row.studentNumber},attended\n`], "rows.csv"));
    upload.set("intent", "record");
    expect((await call("POST", `${roster}/previews`, 409, upload)).body.code).toBe("INVALID_STATE");
    await call("POST", `${roster}/previews`, 403, {}, undefined, false);
    await call("POST", "/manager/activities/UNKNOWN/sessions/1/attendance/previews", 404, {});
    expect((await call("GET", roster, 200)).body.data).toEqual(before);
  });

  it("uses the revised list endpoint and rejects missing or stale preconditions before saving", async () => {
    resetAttendanceListMock();
    try {
      const session = "/manager/attendance-result/activities/UC21-B2-OUTREACH/sessions/810";
      const created = await call("POST", `${session}/previews`, 201, { operation: "create", registrationIds: ["1"] });
      const path = `/manager/attendance-result/previews/${created.body.data.previewId}`;
      expect(created.headers.get("Location")).toBe(`/api/v1${path}`);
      expect(created.etag).toBeTruthy();
      const command = { confirmed: true };
      await call("POST", `${path}/confirm`, 428, command);
      await call("POST", `${path}/confirm`, 412, command, '"stale"');
      expect((await call("GET", session + "?view=attendees", 200)).body.data.session.listState).toBe("missing");
      const saved = await call("POST", `${path}/confirm`, 200, command, created.etag);
      expect((await call("POST", `${path}/confirm`, 200, command, created.etag)).body).toEqual(saved.body);
      const current = (await call("GET", session + "?view=attendees", 200)).body.data;
      expect(current.session.listState).toBe("saved_nonempty");
      expect(current.items.map((item: { student: { registrationId: string } }) => item.student.registrationId)).toEqual(["1"]);
      const unknown = "/manager/attendance-previews/00000000-0000-4000-8000-000000000001";
      await call("POST", `${unknown}/confirm`, 404, { rowIds: ["1"] });
      await call("PATCH", unknown, 404, { edits: [] });
    } finally {
      resetAttendanceListMock();
    }
  });
});
