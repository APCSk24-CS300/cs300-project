import { expect, it } from "vitest";
import { readDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const base = "http://localhost:8080/api/v1";
async function get(path: string, status: number, actor?: string) {
  const user = readDb().users.find(item => item.id === actor);
  const res = await fetch(base + path, { headers: user ? { Authorization: `Bearer ${issueToken(user).token}` } : {} });
  const body = await res.json();
  expect(res.status).toBe(status);
  assertMatchesContract("GET", path, status, body);
  return body.data;
}

it("serves scoped list, detail and semester contracts", async () => {
  await get("/participation/me", 401);
  await get("/participation/me", 403, "user-002");
  await get("/participation/me/201", 404, "user-001");
  const result = await get("/participation/me?limit=2&page=2", 200, "user-001");
  expect(result.items.map((item: { registrationId: string }) => item.registrationId)).toEqual(["103", "102"]);
  const filtered = await get("/participation/me?semesterId=20262&activityId=HISTORY-101", 200, "user-001");
  expect(filtered.items).toHaveLength(1);
  expect(filtered.items[0].activity).toMatchObject({ activityId: "HISTORY-101", scoringSemesterId: "20261" });
  expect(filtered.items[0].semesterIds).toContain("20262");
  const detail = await get("/participation/me/102", 200, "user-001");
  expect(detail).toMatchObject({ outcome: null, verifiedAt: null, integrityIssue: "MISSING_VERIFIED_PARTICIPATION" });
  const searched = await get("/participation/me?q=sinh%20hoat&semesterIds=20261,20262",200,"user-001");
  expect(searched.items).toHaveLength(1);
  expect(searched.items[0].activity.activityId).toBe("HISTORY-104");
  expect(searched.items[0].scheduleTimes).toHaveLength(1);
  await get("/participation/me?semesterId=20261&semesterIds=20262",400,"user-001");
  const semesters = await get("/training-scores/me/semesters?academicYear=2026-2027", 200, "user-001");
  expect(semesters.items).toHaveLength(2);
});
