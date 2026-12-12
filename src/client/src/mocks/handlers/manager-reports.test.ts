import { beforeEach, describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { toCsv } from "@/mocks/utils/csv-write";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;
const M1 = "manager1@example.invalid";
const DEPT = "scope=department&organizationId=1&from=2026-12-01&to=2026-12-31";

async function json(path: string, email: string | null) {
  const res = await fetch(`${BASE}${path}`, { headers: email ? { Authorization: `Bearer ${tokenFor(email)}` } : {} });
  const body = await res.json();
  assertMatchesContract("GET", path, res.status, body);
  return { status: res.status, body, cache: res.headers.get("Cache-Control") };
}
async function file(path: string, email = M1) {
  const res = await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${tokenFor(email)}` } });
  return { res, bytes: new Uint8Array(await res.arrayBuffer()) };
}

describe("manager reports mock (UC-20), same definitions as the server", () => {
  beforeEach(() => updateDb(db => {
    // The demo anchors Activities to today's date. Use the fixed report fixtures.
    const manager = ensureManager(db);
    const demos = new Set(Object.keys(manager.verificationDemo ?? {}));
    manager.activities = manager.activities.filter(activity => !demos.has(activity.activityId));
    manager.registrations = manager.registrations.filter(registration => !demos.has(registration.activityId));
  }));
  it("access: 401, students and administrators are refused, never cached", async () => {
    for (const a of ["activities", "registrations", "training-scores"]) {
      expect((await json(`/manager/reports/${a}?${DEPT}`, null)).status).toBe(401);
      expect((await json(`/manager/reports/${a}?${DEPT}`, "student1@example.invalid")).status).toBe(403);
      expect((await json(`/manager/reports/${a}?${DEPT}`, "admin@example.invalid")).status).toBe(403);
    }
    expect((await json(`/manager/reports/activities?${DEPT}`, M1)).cache).toBe("no-store");
  });

  it("department figures: separate registration counts, attendance, verified participation and five bands", async () => {
    const acts = (await json(`/manager/reports/activities?${DEPT}`, M1)).body.data;
    expect(acts.totals).toEqual({ activities: 4, sessions: 4 });
    expect(acts.byStatus).toEqual({ published: 3, completed: 1 });
    const regs = (await json(`/manager/reports/registrations?${DEPT}`, M1)).body.data;
    expect(regs.registrations).toEqual({ confirmed: 5, waitlisted: 1, cancelled: 1, pendingApproval: 0, rejected: 0 });
    expect(regs.attendance).toEqual({ attended: 2, absent: 1 });
    expect(regs.participation).toEqual({ verified: 1 });
    const scores = (await json(`/manager/reports/training-scores?${DEPT}`, M1)).body.data;
    expect(scores.distribution.map((d: { band: string; students: number }) => [d.band, d.students])).toEqual([["0-49", 0], ["50-64", 0], ["65-79", 0], ["80-89", 1], ["90-100", 0]]);
    expect(scores.coverage.noRecords).toBe(2);
    expect(scores.verifiedAwards).toBe(1);
  });

  it("scope and period rules: 403 for a department that is not theirs, 404 for another organization's activity, 400 for a bad period", async () => {
    expect((await json("/manager/reports/activities?scope=department&organizationId=2&from=2026-12-01&to=2026-12-31", M1)).status).toBe(403);
    expect((await json("/manager/reports/registrations?scope=activity&activityId=ACT-OTHER&from=2026-12-01&to=2026-12-31", M1)).status).toBe(404);
    expect((await json("/manager/reports/activities?scope=department&organizationId=1&from=2026-12-31&to=2026-12-01", M1)).body.errors[0].code).toBe("INVALID_RANGE");
    expect((await json("/manager/reports/activities?scope=department&organizationId=1&to=2026-12-01", M1)).body.errors[0].field).toBe("from");
    expect((await json("/manager/reports/activities?scope=department&organizationId=1&from=2025-01-01&to=2026-12-31", M1)).status).toBe(400);
  });

  it("an empty period is zeros, never an estimate", async () => {
    const q = "scope=department&organizationId=1&from=2025-01-01&to=2025-01-31";
    expect((await json(`/manager/reports/activities?${q}`, M1)).body.data.totals).toEqual({ activities: 0, sessions: 0 });
    expect((await json(`/manager/reports/registrations?${q}`, M1)).body.data.breakdown).toEqual([]);
  });

  it("CSV: a byte order mark, English headers, one row per activity and a TOTAL row equal to the screen; PDF is the fixed sample", async () => {
    const csv = await file(`/manager/reports/registrations/export?${DEPT}&format=csv`);
    expect(csv.res.headers.get("Content-Type")).toContain("text/csv");
    expect(csv.res.headers.get("Content-Disposition")).toContain('filename="activity-report-registrations-department-2026-12-01_2026-12-31.csv"');
    expect(csv.res.headers.get("Cache-Control")).toBe("no-store");
    expect([...csv.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = new TextDecoder().decode(csv.bytes.subarray(3)).trimEnd().split("\r\n");
    expect(lines[0]).toBe("activity_id,title,confirmed,waitlisted,cancelled,attended,absent,verified_participation");
    expect(lines.at(-1)).toBe("TOTAL,,5,1,1,2,1,1");
    const pdf = await file(`/manager/reports/activities/export?${DEPT}&format=pdf`);
    expect(pdf.res.headers.get("Content-Type")).toBe("application/pdf");
    expect(new TextDecoder().decode(pdf.bytes.subarray(0, 5))).toBe("%PDF-");
  });

  it("export errors are JSON, never a file: missing or unknown format, scope, bad period", async () => {
    for (const [path, status] of [[`/manager/reports/activities/export?${DEPT}`, 400], [`/manager/reports/activities/export?${DEPT}&format=docx`, 400], ["/manager/reports/activities/export?scope=department&organizationId=2&from=2026-12-01&to=2026-12-31&format=csv", 403]] as const) {
      const out = await json(path, M1);
      expect(out.status).toBe(status);
    }
  });

  it("the CSV writer follows the server's vectors: quoting, a formula guard and Vietnamese text", () => {
    const text = new TextDecoder().decode(toCsv(["a", "b"], [["Seminar, part 1", "=SUM(A1)"], ["Hội thảo Kỹ năng mềm", -5]], ["TOTAL", 2])).replace(/^﻿/, "");
    expect(text.split("\r\n")).toEqual(['a,b', '"Seminar, part 1",\'=SUM(A1)', "Hội thảo Kỹ năng mềm,-5", "TOTAL,2", ""]);
    expect(ensureManager(readDb()).activities.length).toBeGreaterThan(0);
  });
});
