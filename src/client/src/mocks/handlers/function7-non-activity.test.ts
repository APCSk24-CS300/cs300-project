import { expect, it, vi } from "vitest";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const root = "/manager/non-activity-scores";
const scope = { facultyId: "120", semesterId: "20261" };
const item = (occurrenceCount: number, studentNumber = "23127001", criterionId = "SERVICE") =>
  ({ studentNumber, criterionId, occurrenceCount });

async function call(method: string, path: string, status: number, data?: unknown, etag?: string, actor = "user-002") {
  const user = readDb().users.find(user => user.id === actor);
  const headers = new Headers(user ? { Authorization: `Bearer ${issueToken(user).token}` } : {});
  if (etag) headers.set("If-Match", etag);
  if (data !== undefined && !(data instanceof FormData)) headers.set("Content-Type", "application/json");
  const res = await fetch("http://localhost:8080/api/v1" + path, {
    method, headers, body: data instanceof FormData ? data : JSON.stringify(data),
  });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(status);
  assertMatchesContract(method, path, status, body);
  return { data: body.data, code: body.code, etag: res.headers.get("ETag") ?? undefined, headers: res.headers };
}

async function preview(rows: ReturnType<typeof item>[], selected = scope) {
  const result = await call("POST", `${root}/previews`, 201, { ...selected, rows });
  return { ...result, path: `/manager/non-activity-score-previews/${result.data.previewId}` };
}

it("scopes reference data, historical membership and approved policy", async () => {
  await call("GET", `${root}/faculties`, 401, undefined, undefined, "");
  await call("GET", `${root}/faculties`, 403, undefined, undefined, "user-001");
  updateDb(db => {
    const manager = db.users.find(user => user.id === "user-002")!;
    db.users.push({ ...manager, id: "uc22-other-manager" });
  });
  expect((await call("GET", `${root}/faculties`, 200, undefined, undefined, "uc22-other-manager")).data.items).toEqual([]);
  expect((await call("GET", `${root}/faculties`, 200)).data.items).toHaveLength(1);
  await call("GET", `${root}/semesters?facultyId=110`, 403);
  expect((await call("GET", `${root}/semesters?facultyId=120&academicYear=2025-2026`, 200)).data.items).toHaveLength(2);
  expect((await call("GET", `${root}/criteria?facultyId=120&semesterId=20251`, 200)).data.items).toEqual([]);
  const unavailable = await preview([item(3)], { ...scope, semesterId: "20251" });
  expect(unavailable.data.rows.items[0].issues[0].code).toBe("SCORING_CONFIGURATION_REQUIRED");
  const historical = await preview([item(3, "23127003"), item(2, "23127004")], { ...scope, semesterId: "20252" });
  expect(historical.data.rows.items[0]).toMatchObject({ disposition: "ready", signedScoreChange: "3.75" });
  expect(historical.data.rows.items[1]).toMatchObject({ studentNumber: null, issues: [{ code: "HISTORICAL_FACULTY_UNVERIFIED" }] });
});

it("repairs CSV conflicts, confirms one duplicate group and protects reductions, revisions and replay", async () => {
  const file = new File(["studentNumber,criterionId,occurrenceCount\n23127001,SERVICE,0\n23127001,SERVICE,3\n23127001,SERVICE,0\n23127004,SERVICE,1e1"], "counts.csv");
  const form = new FormData();
  form.set("file", file);
  await call("POST", `${root}/previews`, 400, form);
  form.set("facultyId", scope.facultyId);
  form.set("semesterId", scope.semesterId);
  const created = await call("POST", `${root}/previews`, 201, form);
  const path = `/manager/non-activity-score-previews/${created.data.previewId}`;
  expect(created.headers.get("Location")).toBe(`/api/v1${path}`);
  expect(created.headers.get("Cache-Control")).toBe("no-store");
  expect(created.data.rows.items.map((row: { disposition: string }) => row.disposition)).toEqual(["conflict", "conflict", "conflict", "invalid"]);
  const before = await preview([item(5)]);
  const repair = { edits: [{ rowId: created.data.rows.items[1].rowId, ...item(0) }], excludeRowIds: [created.data.rows.items[3].rowId] };
  await call("PATCH", path, 428, repair);
  const reviewed = await call("PATCH", path, 200, repair, created.etag);
  const row = reviewed.data.rows.items[0];
  expect(row).toMatchObject({ disposition: "duplicate_group", rowNumbers: [1, 2, 3], duplicateRowNumbers: [2, 3],
    currentCount: 2, submittedCount: 0, signedScoreChange: "-5", requiresReductionConfirmation: true });
  const body = { rowIds: [row.rowId], reductionConfirmations: [row.rowId], reason: "Corrected fixture count" };
  await call("POST", `${path}/confirm`, 412, body, created.etag);
  await call("POST", `${path}/confirm`, 422, { ...body, reductionConfirmations: [] }, reviewed.etag);
  await call("POST", `${path}/confirm`, 422, { ...body, rowIds: [created.data.rows.items[0].rowId] }, reviewed.etag);
  const done = await call("POST", `${path}/confirm`, 200, body, reviewed.etag);
  expect(done.data.resultRows).toEqual([{ rowId: row.rowId, outcome: "applied", beforeCount: 2, afterCount: 0, signedScoreChange: "-5" }]);
  expect((await call("POST", `${path}/confirm`, 200, body, reviewed.etag)).data).toEqual(done.data);
  await call("POST", `${path}/confirm`, 409, { ...body, reason: "Different" }, reviewed.etag);
  const stale = await call("POST", `${before.path}/confirm`, 409, {
    rowIds: [before.data.rows.items[0].rowId], reductionConfirmations: [], reason: "Stale",
  }, before.etag);
  expect(stale.code).toBe("STALE_PREVIEW");
  const refreshed = await call("PATCH", before.path, 200, {}, before.etag);
  expect(refreshed.data.rows.items[0]).toMatchObject({ currentCount: 0, signedScoreChange: "12.5" });
  const stable = await preview([item(0), item(3, "23127004", "CONDUCT")]);
  expect(stable.data.rows.items[0]).toMatchObject({ disposition: "unchanged", signedScoreChange: "0" });
  expect(stable.data.rows.items[1]).toMatchObject({ signedScoreChange: "-3.75", direction: "increase" });
  await call("DELETE", stable.path, 200, undefined, stable.etag);
  expect((await call("GET", stable.path, 200)).data.state).toBe("cancelled");
});

it("paginates reviewed inputs and expires a preview without applying any rows", async () => {
  const created = await preview([item(4, "23127004"), item(21, "23127004", "CONDUCT")]);
  const page = await call("GET", `${created.path}?page=2&limit=1`, 200);
  expect(page.data.rows).toMatchObject({ pagination: { page: 2, limit: 1, totalItems: 2 },
    items: [{ disposition: "invalid", issues: [{ code: "OCCURRENCE_COUNT_OUT_OF_BOUNDS" }] }] });
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(created.data.expiresAt));
  try {
    expect((await call("GET", created.path, 200)).data.state).toBe("expired");
    const confirm = await call("POST", `${created.path}/confirm`, 409, {
      rowIds: [created.data.rows.items[0].rowId], reductionConfirmations: [], reason: "Expired fixture",
    }, created.etag);
    expect(confirm.code).toBe("IMPORT_EXPIRED");
  } finally {
    clock.mockRestore();
  }
  const next = await preview([item(4, "23127004")]);
  expect(next.data.rows.items[0]).toMatchObject({ currentCount: 0, submittedCount: 4, signedScoreChange: "10" });
});

it("requires the live score submission grant after a manager has reviewed a preview", async () => {
  const reviewed = await preview([item(4)]);
  updateDb(db => {
    const current = db.userPermissions?.["user-002"] ?? db.rolePermissions["role-manager"];
    (db.userPermissions ??= {})["user-002"] = current.filter(code => code !== "score.submit");
  });
  await call("POST", reviewed.path + "/confirm", 403, {
    rowIds: [reviewed.data.rows.items[0].rowId], reductionConfirmations: [], reason: "Reviewed mock count",
  }, reviewed.etag);
  updateDb(db => { delete db.userPermissions?.["user-002"]; });
  const fresh = await preview([item(4)]);
  expect(fresh.data.rows.items[0]).toMatchObject({
    currentCount: reviewed.data.rows.items[0].currentCount, submittedCount: 4,
  });
});
