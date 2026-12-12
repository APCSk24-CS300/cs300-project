import { describe, expect, it } from "vitest";
import { readDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

async function get(path: string, email: string | null = "admin@example.invalid") {
  const res = await fetch(`${BASE}${path}`, { headers: email ? { Authorization: `Bearer ${tokenFor(email)}` } : {} });
  const json = await res.json();
  assertMatchesContract("GET", path, res.status, json);
  return { status: res.status, body: json, cache: res.headers.get("Cache-Control") };
}

describe("system reports (UC-31)", () => {
  it("is administrator only", async () => {
    expect((await get("/admin/reports/activities", null)).status).toBe(401);
    expect((await get("/admin/reports/activities", "student1@example.invalid")).status).toBe(403);
    expect((await get("/admin/reports/registrations", "manager1@example.invalid")).status).toBe(403);
  });

  it("registrations: separate counts per Monday week, never cached", async () => {
    const res = await get("/admin/reports/registrations");
    expect(res.cache).toBe("no-store");
    expect(res.body.data.totals).toEqual({ confirmed: 2, waitlisted: 1, cancelled: 1 });
    expect(res.body.data.weekly.map((w: { weekStart: string }) => w.weekStart)).toEqual(["2026-09-07", "2026-09-14", "2026-10-05"]);
    expect((await get("/admin/reports/registrations?organizationId=2")).body.data.totals).toEqual({ confirmed: 1, waitlisted: 0, cancelled: 0 });
  });

  it("training scores: five bands and separate coverage for students without a score", async () => {
    const res = await get("/admin/reports/training-scores?semesterId=20261");
    expect(res.body.data.distribution.map((b: { range: string; studentCount: number }) => [b.range, b.studentCount])).toEqual([["0-49", 0], ["50-64", 0], ["65-79", 1], ["80-89", 1], ["90-100", 0]]);
    expect(res.body.data.averageScore).toBe(77.5);
    expect(res.body.data.coverage.noRecords).toBe(1);
  });

  it("activities: totals and breakdowns", async () => {
    const res = await get("/admin/reports/activities?semesterId=20261");
    expect(res.body.data.totals.activities).toBe(2);
    expect(res.body.data.byCategory.map((c: { name: string }) => c.name)).toEqual(["Research", "Volunteering"]);
  });

  it("zero data is a normal answer; an invalid range is 400", async () => {
    const empty = await get("/admin/reports/registrations?from=2030-01-01&to=2030-01-31");
    expect(empty.status).toBe(200);
    expect(empty.body.data.weekly).toEqual([]);
    const bad = await get("/admin/reports/registrations?from=2026-12-02&to=2026-12-01");
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0].field).toBe("to");
  });
});
