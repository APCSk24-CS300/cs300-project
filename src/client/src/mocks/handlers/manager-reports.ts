import { http } from "msw";
import { ensureManager, scopeOf, subtree, type MockActivity, type MockManager } from "@/mocks/db/manager-activities";
import type { MockDb } from "@/mocks/db/types";
import { withAuth, withFailureSwitch, type AuthContext } from "@/mocks/handlers/guards";
import { toCsv } from "@/mocks/utils/csv-write";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";

/**
 * Manager reports and their export (spec 007, UC-20) in the mock, with the same definitions, scope rules, period rules and status codes as the
 * server: the period decides what is counted (first session start in Vietnam time), confirmed, waitlisted and cancelled stay separate, and a
 * failed aggregation is an error. Export: the CSV is built with the same rules as the server; the PDF is ONE FIXED SAMPLE DOCUMENT (a known
 * limitation of mock mode, recorded in the PR notes): its content never changes with the filters.
 */

type Area = "activities" | "registrations" | "training-scores";
interface Query { scope: "activity" | "department"; activityId?: string; organizationId?: string; organizationIds?: string[]; from: string; to: string }
type FieldError = { field: string; code: string; message: string };

const DAY = 24 * 3_600_000;
const guarded = (op: "viewManagerReport" | "exportManagerReport", resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch(op, withAuth(resolver, { requireRole: "manager" }));
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const BANDS: { range: string; min: number }[] = [{ range: "0-49", min: -Infinity }, { range: "50-64", min: 50 }, { range: "65-79", min: 65 }, { range: "80-89", min: 80 }, { range: "90-100", min: 90 }];
const bandOf = (total: number) => [...BANDS].reverse().find((b) => total >= b.min)!.range;

function resolve(db: MockDb, userId: string, raw: URLSearchParams): { ok: true; q: Query } | { ok: false; response: Response } {
  const m = ensureManager(db);
  const scope = raw.get("scope");
  const activityId = raw.get("activityId")?.trim() || undefined;
  const organizationId = raw.get("organizationId")?.trim() || undefined;
  const errors: FieldError[] = [];
  if (scope !== "activity" && scope !== "department") errors.push({ field: "scope", code: "INVALID_VALUE", message: "Use activity or department" });
  if (scope === "activity" && !activityId) errors.push({ field: "activityId", code: "REQUIRED", message: "Choose the activity" });
  if (scope === "department" && !organizationId) errors.push({ field: "organizationId", code: "REQUIRED", message: "Choose the department" });
  if (errors.length > 0) return { ok: false, response: fail(400, "VALIDATION_FAILED", "Validation failed", errors) };
  const orgs = scopeOf(m, userId).organizationIds;
  let organizationIds: string[] | undefined;
  if (scope === "department") {
    if (!orgs.includes(organizationId!)) return { ok: false, response: fail(403, "FORBIDDEN", "You do not have permission to perform this operation.") };
    organizationIds = subtree(organizationId!).filter((id) => orgs.includes(id));
  } else {
    const a = m.activities.find((x) => x.activityId === activityId);
    if (!a || !orgs.includes(a.organizationId)) return { ok: false, response: fail(404, "NOT_FOUND", "This activity does not exist") };
  }
  const from = raw.get("from");
  const to = raw.get("to");
  if (!isDate(from)) errors.push({ field: "from", code: !from ? "REQUIRED" : "INVALID_VALUE", message: "Enter the first day as YYYY-MM-DD" });
  if (!isDate(to)) errors.push({ field: "to", code: !to ? "REQUIRED" : "INVALID_VALUE", message: "Enter the last day as YYYY-MM-DD" });
  if (isDate(from) && isDate(to)) {
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY;
    if (days < 0) errors.push({ field: "to", code: "INVALID_RANGE", message: "The last day must not be before the first day" });
    else if (days > 366) errors.push({ field: "to", code: "INVALID_RANGE", message: "Choose a period of at most 366 days" });
  }
  if (errors.length > 0) return { ok: false, response: fail(400, "VALIDATION_FAILED", "Validation failed", errors) };
  return { ok: true, q: { scope: scope as Query["scope"], activityId, organizationId, organizationIds, from: from as string, to: to as string } };
}

function inPeriod(m: MockManager, q: Query): MockActivity[] {
  const from = Date.parse(`${q.from}T00:00:00+07:00`);
  const to = Date.parse(`${q.to}T00:00:00+07:00`) + DAY;
  return m.activities
    .filter((a) => {
      if (q.scope === "department" ? !(q.organizationIds ?? [q.organizationId]).includes(a.organizationId) : a.activityId !== q.activityId) return false;
      const anchor = a.sessions.length > 0 ? Math.min(...a.sessions.map((s) => Date.parse(s.startsAt))) : a.registrationOpensAt ? Date.parse(a.registrationOpensAt) : Number.NaN;
      return anchor >= from && anchor < to;
    })
    .sort((x, y) => x.title.localeCompare(y.title) || x.activityId.localeCompare(y.activityId));
}

const header = (q: Query) => ({ scope: q.scope, activityId: q.activityId ?? null, organizationId: q.organizationId ?? null, period: { from: q.from, to: q.to } });

export function buildReport(db: MockDb, q: Query, area: Area) {
  const m = ensureManager(db);
  const list = inPeriod(m, q);
  if (area === "activities") {
    const byStatus: Record<string, number> = {};
    for (const a of list) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
    return { ...header(q), totals: { activities: list.length, sessions: list.reduce((n, a) => n + a.sessions.length, 0) }, byStatus, breakdown: list.map((a) => ({ activityId: a.activityId, title: a.title, status: a.status })) };
  }
  const regs = (id: string) => m.registrations.filter((r) => r.activityId === id);
  if (area === "registrations") {
    const breakdown = list.map((a) => ({
      activityId: a.activityId, title: a.title, confirmed: regs(a.activityId).filter((r) => r.status === "confirmed").length, waitlisted: regs(a.activityId).filter((r) => r.status === "waitlisted").length,
      cancelled: regs(a.activityId).filter((r) => r.status === "cancelled").length, attended: regs(a.activityId).filter((r) => r.attended === true).length,
      absent: regs(a.activityId).filter((r) => r.attended === false).length, verified: regs(a.activityId).filter((r) => r.verified === true).length,
    }));
    const all = list.flatMap((a) => regs(a.activityId));
    const total = (f: (b: (typeof breakdown)[number]) => number) => breakdown.reduce((n, b) => n + f(b), 0);
    return {
      ...header(q),
      registrations: { confirmed: total((b) => b.confirmed), waitlisted: total((b) => b.waitlisted), cancelled: total((b) => b.cancelled), pendingApproval: all.filter((r) => r.status === "pending_approval").length, rejected: all.filter((r) => r.status === "rejected").length },
      attendance: { attended: total((b) => b.attended), absent: total((b) => b.absent) }, participation: { verified: total((b) => b.verified) }, breakdown,
    };
  }
  const confirmed = list.flatMap((a) => regs(a.activityId).filter((r) => r.status === "confirmed"));
  const awards = confirmed.filter((r) => r.verified && r.points != null);
  const perStudent = new Map<string, number>();
  for (const r of awards) perStudent.set(r.userId, (perStudent.get(r.userId) ?? 0) + (r.points ?? 0));
  const counts = new Map<string, number>();
  for (const t of perStudent.values()) counts.set(bandOf(t), (counts.get(bandOf(t)) ?? 0) + 1);
  const coverage = { scored:perStudent.size,confirmedZero:[...perStudent.values()].filter(total => total === 0).length,incomplete:0,unavailable:0,
    noRecords:new Set(confirmed.map(r => r.userId)).size-perStudent.size,notAssessed:0 };
  return { ...header(q), verifiedAwards: awards.length,coverage,distribution: BANDS.map((b) => ({ band: b.range, students: counts.get(b.range) ?? 0 })) };
}

type Table = { headers: string[]; rows: (string | number)[][]; total: (string | number)[] };

function tableOf(area: Area, report: ReturnType<typeof buildReport>): Table {
  if (area === "activities") {
    const r = report as ReturnType<typeof buildReport> & { totals: { activities: number; sessions: number }; breakdown: { activityId: string; title: string; status: string }[] };
    return { headers: ["activity_id", "title", "status"], rows: r.breakdown.map((b) => [b.activityId, b.title, b.status]), total: ["TOTAL", `${r.totals.activities} activities, ${r.totals.sessions} sessions`, ""] };
  }
  if (area === "registrations") {
    const r = report as ReturnType<typeof buildReport> & { breakdown: { activityId: string; title: string; confirmed: number; waitlisted: number; cancelled: number; attended: number; absent: number; verified: number }[] };
    const rows = r.breakdown.map((b) => [b.activityId, b.title, b.confirmed, b.waitlisted, b.cancelled, b.attended, b.absent, b.verified]);
    const sum = (i: number) => rows.reduce((n, row) => n + Number(row[i]), 0);
    return { headers: ["activity_id", "title", "confirmed", "waitlisted", "cancelled", "attended", "absent", "verified_participation"], rows, total: ["TOTAL", "", sum(2), sum(3), sum(4), sum(5), sum(6), sum(7)] };
  }
  const r = report as Extract<ReturnType<typeof buildReport>,{ verifiedAwards: number }>;
  const rows = r.distribution.map((d) => [d.band,d.students]);
  rows.push(["Incomplete evidence",r.coverage.incomplete],["Unavailable",r.coverage.unavailable],
    ["No records",r.coverage.noRecords],["Not assessed",r.coverage.notAssessed],["Confirmed zero (within scored)",r.coverage.confirmedZero]);
  return { headers: ["band", "students"], rows, total: ["TOTAL", Object.values(r.coverage).reduce((sum,count) => sum+count,0)-r.coverage.confirmedZero] };
}

/** One small, valid PDF page. Mock mode only: the real PDF is made by the server (see the PR notes). */
const SAMPLE_PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 66>>stream\nBT /F1 14 Tf 72 760 Td (Sample report (mock mode)) Tj ET\nendstream\nendobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R/Size 6>>\n%%EOF\n";

const AREAS: Area[] = ["activities", "registrations", "training-scores"];

export const managerReportHandlers = AREAS.flatMap((area) => [
  http.get(apiUrl(`/manager/reports/${area}`), guarded("viewManagerReport", async ({ request }, { db, user }: AuthContext) => {
    await delay();
    const r = resolve(db, user.id, new URL(request.url).searchParams);
    if (!r.ok) return r.response;
    return ok(buildReport(db, r.q, area), 200, { "Cache-Control": "no-store" });
  })),

  http.get(apiUrl(`/manager/reports/${area}/export`), guarded("exportManagerReport", async ({ request }, { db, user }: AuthContext) => {
    await delay();
    const params = new URL(request.url).searchParams;
    const format = params.get("format");
    if (format !== "csv" && format !== "pdf") return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "format", code: format === null ? "REQUIRED" : "INVALID_VALUE", message: "Use csv or pdf" }]);
    const r = resolve(db, user.id, params);
    if (!r.ok) return r.response;
    const name = `activity-report-${area}-${r.q.scope}-${r.q.from}_${r.q.to}.${format}`;
    const headers = { "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (format === "pdf") return new Response(SAMPLE_PDF, { status: 200, headers: { ...headers, "Content-Type": "application/pdf" } });
    const t = tableOf(area, buildReport(db, r.q, area));
    return new Response(new Blob([toCsv(t.headers, t.rows, t.total) as BlobPart]), { status: 200, headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } });
  })),
]);
