import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

// The same vectors and expectations the server tests read (specs/007-activity-management/samples, D-021).
const SAMPLES = path.resolve(process.cwd(), "../specs/007-activity-management/samples");
const vectors = readFileSync(path.join(SAMPLES, "import-vectors.csv"), "utf8");
const fixtures = JSON.parse(readFileSync(path.join(SAMPLES, "rule-cases.json"), "utf8"));

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;
const M1 = "manager1@example.invalid";

async function upload(email: string | null, resource: string | null, name: string | null, content = vectors) {
  const form = new FormData();
  if (resource !== null) form.append("resource", resource);
  if (name !== null) form.append("file", new File([content], name, { type: "text/csv" }));
  const res = await fetch(`${BASE}/manager/imports`, { method: "POST", headers: email ? { Authorization: `Bearer ${tokenFor(email)}` } : {}, body: form });
  const json = await res.json();
  assertMatchesContract("POST", "/manager/imports", res.status, json);
  return { status: res.status, body: json };
}

async function call(method: string, path_: string, email: string) {
  const res = await fetch(`${BASE}${path_}`, { method, headers: { Authorization: `Bearer ${tokenFor(email)}` } });
  const json = await res.json();
  assertMatchesContract(method, path_, res.status, json);
  return { status: res.status, body: json };
}

describe("manager activity import mock (UC-18 A11)", () => {
  it("every row of the shared vectors gets the expected result and codes, and nothing is created yet", async () => {
    const before = ensureManager(readDb()).activities.length;
    const out = await upload(M1, "activities", "import-vectors.csv");
    expect(out.status).toBe(201);
    expect([out.body.data.totalRows, out.body.data.validRows, out.body.data.invalidRows]).toEqual([8, 3, 5]);
    for (const want of fixtures.importVectors.expectations) {
      const got = out.body.data.rows[want.row - 1];
      expect(got.status, `row ${want.row}`).toBe(want.status);
      expect(got.errors.map((e: { field: string; code: string }) => `${e.field}:${e.code}`).sort(), `row ${want.row}`).toEqual((want.errors ?? []).map((e: { field: string; code: string }) => `${e.field}:${e.code}`).sort());
    }
    expect(ensureManager(readDb()).activities.length).toBe(before);
  });

  it("confirm creates only the valid rows as drafts the importer manages; a second confirm creates nothing", async () => {
    const session = (await upload(M1, "activities", "import-vectors.csv")).body.data;
    const before = ensureManager(readDb()).activities.length;
    const done = await call("POST", `/manager/imports/${session.id}/confirm`, M1);
    expect(done.status).toBe(200);
    expect(done.body.data.result).toEqual({ created: 3, skipped: 5 });
    const manager = readDb().manager!;
    expect(manager.activities.length).toBe(before + 3);
    const created = manager.activities.filter((a) => a.activityId.startsWith("ACT-NEW-"));
    expect(created.every((a) => a.status === "draft" && manager.links.includes(`user-002|${a.activityId}`))).toBe(true);
    expect(created.find((a) => a.title === "Hội thảo Kỹ năng mềm")?.capacity).toBeNull();
    const again = await call("POST", `/manager/imports/${session.id}/confirm`, M1);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ALREADY_CONFIRMED");
    expect(readDb().manager!.activities.length).toBe(before + 3);
  });

  it("a session belongs to its creator; cancel then confirm is refused", async () => {
    updateDb((db) => {
      const manager1 = db.users.find((u) => u.email === M1)!;
      db.users.push({ ...manager1, id: "user-m2", email: "m2@example.invalid" });
      ensureManager(db).members.push({ userId: "user-m2", organizationId: "1", scopeLevel: "faculty" });
    });
    const session = (await upload(M1, "activities", "import-vectors.csv")).body.data;
    for (const [method, p] of [["GET", `/manager/imports/${session.id}`], ["POST", `/manager/imports/${session.id}/confirm`], ["DELETE", `/manager/imports/${session.id}`]] as const) {
      expect((await call(method, p, "m2@example.invalid")).status, `${method} as m2`).toBe(404);
    }
    expect((await call("DELETE", `/manager/imports/${session.id}`, M1)).status).toBe(200);
    expect((await call("POST", `/manager/imports/${session.id}/confirm`, M1)).body.code).toBe("IMPORT_EXPIRED");
  });

  it("file problems: empty, wrong type, missing columns, wrong resource, no file; access: 401 and 403", async () => {
    expect((await upload(M1, "activities", "x.csv", "")).body.code).toBe("UNSUPPORTED_FILE");
    expect((await upload(M1, "activities", "x.txt", "a,b\n1,2\n")).status).toBe(400);
    const missing = await upload(M1, "activities", "x.csv", "name,when\nA,B\n");
    expect(missing.body.message).toMatch(/needs these columns: title, organizationid/);
    expect((await upload(M1, "users", "import-vectors.csv")).body.errors[0].field).toBe("resource");
    expect((await upload(M1, "activities", null)).status).toBe(400);
    expect((await upload(null, "activities", "import-vectors.csv")).status).toBe(401);
    expect((await upload("student1@example.invalid", "activities", "import-vectors.csv")).status).toBe(403);
    expect((await upload("admin@example.invalid", "activities", "import-vectors.csv")).status).toBe(403);
  });

  it("the template is a CSV with a byte order mark and the 20 columns", async () => {
    const res = await fetch(`${BASE}/manager/imports/templates/activities?format=csv`, { headers: { Authorization: `Bearer ${tokenFor(M1)}` } });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("attachment");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.subarray(3)).split("\r\n")[0]!.split(",")).toHaveLength(20);
  });
});
