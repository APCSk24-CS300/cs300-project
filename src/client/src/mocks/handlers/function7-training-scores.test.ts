import { expect, it } from "vitest";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import type { components } from "@/types/openapi.gen";
import { assertMatchesContract } from "../../../tests/contract";

const endpoint = "/training-scores/me";
type Summary = components["schemas"]["SemesterScoreView"];
type Detail = components["schemas"]["ContributionView"];
const detailPath = (id: string) => `${endpoint}/criteria/${id}/contributions`;

async function request<T>(path: string, status: number, actor: string | null = "user-001", method = "GET") {
  const user = readDb().users.find(item => item.id === actor);
  const res = await fetch(`http://localhost:8080/api/v1${path}`, {
    method, headers: user ? { Authorization: `Bearer ${issueToken(user).token}` } : {},
  });
  const body = await res.json();
  expect(res.status).toBe(status);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  assertMatchesContract("GET", path, status, body);
  return body.data as T;
}

it("serves canonical paginated scores and effective signed contributions", async () => {
  const summary = await request<Summary>(`${endpoint}?semesterId=20261&limit=1`, 200);
  expect(summary).toMatchObject({
    state: "authoritative", total: "36.50",
    criteria: { items: [{ cap: "25", subtotal: "25", criterionId: "1" }], pagination: { totalItems: 3, totalPages: 3 } },
  });
  const detail = await request<Detail>(`${detailPath("1")}?semesterId=20261`, 200);
  expect(detail.contributions.items.map(item => item.amount)).toEqual(["-18.50", "29.50", "19.75"]);
  expect(detail.contributions.items[2]).toMatchObject({
    sourceType: "activity_participation", sourceRef: "ACT-COMMUNITY-DAY",
    policyVersionId: "POL-20261-V1", appliedAdjustments: [{ signedChange: "1.25" }],
  });
  const secondPage = await request<Detail>(`${detailPath("1")}?semesterId=20261&page=2&limit=1`, 200);
  expect(secondPage.contributions.items).toMatchObject([{ sourceType: "recognition", amount: "29.50" }]);
});

it("withholds totals and excludes affected evidence and other-semester contributions", async () => {
  const summary = await request<Summary>(`${endpoint}?semesterId=20262`, 200);
  expect(summary).toMatchObject({
    state: "integrity_exception", total: null, blockers: ["SCORING_CONFIGURATION_REQUIRED"],
    integrityIssues: [{ code: "DUPLICATE_ACTIVITY_AWARD" }, { code: "INVALID_AWARD_SOURCE" }],
  });
  const duplicate = await request<Detail>(`${detailPath("1")}?semesterId=20262`, 200);
  expect(duplicate).toMatchObject({ state: "integrity_exception", contributions: { items: [] } });
  const missingPolicy = await request<Detail>(`${detailPath("2")}?semesterId=20262`, 200);
  expect(missingPolicy).toMatchObject({
    state: "configuration_unavailable", blockers: ["SCORING_CONFIGURATION_REQUIRED"], contributions: { items: [] },
  });
});

it("validates requests and scopes every result to the authenticated student", async () => {
  const own = `${endpoint}?semesterId=20261`;
  const detail = `${detailPath("1")}?semesterId=20261`;
  for (const path of [own, detail]) {
    await request(path, 401, null);
    await request(path, 403, "user-002");
    await request(path, 405, "user-001", "POST");
    await request(`${path}&studentId=user-001`, 400);
    await request(`${path}&semesterId=20262`, 400);
  }
  await request(endpoint, 400);
  await request(`${own}&page=0`, 400);
  await request(`${own}&limit=101`, 400);
  await request(`${endpoint}?semesterId=42`, 404);
  await request(`${detailPath("999")}?semesterId=20261`, 404);
  updateDb(db => { db.users.find(user => user.id === "user-004")!.status = "active"; });
  const empty = await request<Summary>(own, 200, "user-004");
  expect(empty).toMatchObject({ state: "no_records", total: "0", criteria: { items: [] } });
  await request(detail, 404, "user-004");
  updateDb(db => {
    const studentRole = db.roles.find(role => role.code === "student")!;
    db.rolePermissions[studentRole.id] = db.rolePermissions[studentRole.id].filter(code => code !== "score.read_own");
  });
  await request(own, 403);
  await request(detail, 403);
});
