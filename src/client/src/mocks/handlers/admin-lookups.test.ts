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
  return { status: res.status, body: json };
}

describe("lookups (D-021)", () => {
  it("are administrator only", async () => {
    for (const path of ["/admin/semesters", "/admin/organizations"]) {
      expect((await get(path, null)).status).toBe(401);
      expect((await get(path, "student1@example.invalid")).status).toBe(403);
      expect((await get(path, "manager1@example.invalid")).status).toBe(403);
    }
  });

  it("semesters: newest first, named from the code, isCurrent by date", async () => {
    const res = await get("/admin/semesters");
    expect(res.body.data.map((s: { semesterId: string }) => s.semesterId)).toEqual(["20262", "20261"]);
    expect(res.body.data[1]).toMatchObject({ code: "12026", name: "Semester 1, 2026-2027", startDate: "2026-09-01", endDate: "2027-01-31" });
    expect(res.body.data.every((s: { isCurrent: unknown }) => typeof s.isCurrent === "boolean")).toBe(true);
  });

  it("organizations: ordered by name, paginated, filtered, and invalid queries are 400", async () => {
    const all = await get("/admin/organizations");
    expect(all.body.data.items.map((o: { name: string }) => o.name)).toEqual(["Chess club", "Faculty of IT", "Old Debate Club", "Student Affairs Office"]);
    expect(all.body.data.pagination).toEqual({ page: 1, limit: 10, totalItems: 4, totalPages: 1 });
    expect((await get("/admin/organizations?limit=3&page=2")).body.data.items).toHaveLength(1);
    expect((await get("/admin/organizations?search=CLUB")).body.data.items.map((o: { id: string }) => o.id)).toEqual(["2", "3"]);
    expect((await get("/admin/organizations?type=faculty_unit")).body.data.items).toHaveLength(1);
    expect((await get("/admin/organizations?isActive=false")).body.data.items.map((o: { id: string }) => o.id)).toEqual(["3"]);
    expect((await get("/admin/organizations?search=zzz")).body.data.items).toEqual([]);
    for (const q of ["page=0", "limit=500", "type=bank", "isActive=maybe"]) {
      const bad = await get(`/admin/organizations?${q}`);
      expect(bad.status, q).toBe(400);
      expect(bad.body.code).toBe("VALIDATION_FAILED");
    }
  });
});
