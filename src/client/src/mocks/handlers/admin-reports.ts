import { http } from "msw";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/**
 * UC-31 System Reports (specs/006-system-admin). Read-only figures over a small fixed dataset, with the server's rules:
 * confirmed / waitlisted / cancelled stay separate, weeks start on Monday, five fixed score bands (students without awards
 * in the first), zero data is a normal answer, an invalid date range is 400. The dataset is not stored in localStorage
 * because reports never change anything.
 */

type FieldError = { field: string; code: string; message: string };

interface Act { id: string; status: string; categoryId: string; organizationId: string; semesterId: string; day: string }
interface Reg { activityId: string; status: "confirmed" | "waitlisted" | "cancelled" | "rejected"; day: string }
interface Award { studentId: string; points: number; semesterId: string; day: string; activityId: string | null }

const CATEGORIES: Record<string, string> = { "1": "Volunteering", "2": "Research" };
const ORGANIZATIONS: Record<string, string> = { "1": "Faculty of IT", "2": "Chess club" };
const STUDENTS = ["s1", "s2", "s3"];
const ACTIVITIES: Act[] = [
  { id: "a1", status: "completed", categoryId: "1", organizationId: "1", semesterId: "20261", day: "2026-09-01" },
  { id: "a2", status: "published", categoryId: "2", organizationId: "2", semesterId: "20261", day: "2026-10-01" },
  { id: "a3", status: "cancelled", categoryId: "1", organizationId: "1", semesterId: "20262", day: "2027-02-01" },
];
const REGISTRATIONS: Reg[] = [
  { activityId: "a1", status: "confirmed", day: "2026-09-07" },
  { activityId: "a1", status: "waitlisted", day: "2026-09-08" },
  { activityId: "a1", status: "cancelled", day: "2026-09-15" },
  { activityId: "a2", status: "confirmed", day: "2026-10-05" },
  { activityId: "a2", status: "rejected", day: "2026-10-05" },
];
const AWARDS: Award[] = [
  { studentId: "s1", points: 55, semesterId: "20261", day: "2026-12-01", activityId: "a1" },
  { studentId: "s1", points: 30, semesterId: "20261", day: "2026-12-02", activityId: "a2" },
  { studentId: "s2", points: 70, semesterId: "20261", day: "2026-12-03", activityId: null },
];
const VERIFIED = new Set(["a1"]);
const BANDS = ["0-49", "50-64", "65-79", "80-89", "90-100"];

const bandIndex = (total: number) => (total >= 90 ? 4 : total >= 80 ? 3 : total >= 65 ? 2 : total >= 50 ? 1 : 0);
const isRealDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;

/** Monday of the week of a YYYY-MM-DD day. */
function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

interface Filters { semesterId?: string; from?: string; to?: string; organizationId?: string }

function readFilters(request: Request): Filters | Response {
  const q = new URL(request.url).searchParams;
  const errors: FieldError[] = [];
  const get = (name: string) => q.get(name)?.trim() || undefined;
  const f: Filters = { semesterId: get("semesterId"), from: get("from"), to: get("to"), organizationId: get("organizationId") };
  if (f.semesterId && !/^[0-9]{1,9}$/.test(f.semesterId)) errors.push({ field: "semesterId", code: "INVALID_FORMAT", message: "Use the semester id from the semester list" });
  if (f.from && !isRealDate(f.from)) errors.push({ field: "from", code: "INVALID_FORMAT", message: "Use YYYY-MM-DD" });
  if (f.to && !isRealDate(f.to)) errors.push({ field: "to", code: "INVALID_FORMAT", message: "Use YYYY-MM-DD" });
  if (f.from && f.to && isRealDate(f.from) && isRealDate(f.to) && f.to < f.from) errors.push({ field: "to", code: "INVALID_RANGE", message: "The end date must not be before the start date" });
  if (f.organizationId && !/^[0-9]{1,18}$/.test(f.organizationId)) errors.push({ field: "organizationId", code: "INVALID_FORMAT", message: "Use the organization id" });
  return errors.length > 0 ? fail(400, "VALIDATION_FAILED", "Validation failed", errors) : f;
}

const inDates = (day: string, f: Filters) => (!f.from || day >= f.from) && (!f.to || day <= f.to);
const activityOk = (a: Act, f: Filters) => (!f.semesterId || a.semesterId === f.semesterId) && (!f.organizationId || a.organizationId === f.organizationId);
const activityById = (id: string) => ACTIVITIES.find((a) => a.id === id)!;

const guarded = (resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch("viewReports", withAuth(resolver, { requireRole: "administrator" }));
const noStore = { "Cache-Control": "no-store" };

export const adminReportHandlers = [
  http.get(apiUrl("/admin/reports/activities"), guarded(async ({ request }) => {
    await delay();
    const f = readFilters(request);
    if (f instanceof Response) return f;
    const acts = ACTIVITIES.filter((a) => activityOk(a, f) && inDates(a.day, f));
    const ids = new Set(acts.map((a) => a.id));
    const group = (key: (a: Act) => string) => [...acts.reduce((m, a) => m.set(key(a), (m.get(key(a)) ?? 0) + 1), new Map<string, number>())];
    const count = (s: string) => acts.filter((a) => a.status === s).length;
    return ok({
      totals: {
        activities: acts.length, published: count("published"), completed: count("completed"), cancelled: count("cancelled"),
        registrationsConfirmed: REGISTRATIONS.filter((r) => r.status === "confirmed" && ids.has(r.activityId)).length,
        verifiedParticipations: [...ids].filter((id) => VERIFIED.has(id)).length,
      },
      byStatus: group((a) => a.status).sort((a, b) => a[0].localeCompare(b[0])).map(([status, c]) => ({ status, count: c })),
      byCategory: group((a) => a.categoryId).map(([id, c]) => ({ categoryId: id, name: CATEGORIES[id], count: c })).sort((a, b) => a.name.localeCompare(b.name)),
      byOrganization: group((a) => a.organizationId).map(([id, c]) => ({ organizationId: id, name: ORGANIZATIONS[id], count: c })).sort((a, b) => a.name.localeCompare(b.name)),
    }, 200, noStore);
  })),

  http.get(apiUrl("/admin/reports/registrations"), guarded(async ({ request }) => {
    await delay();
    const f = readFilters(request);
    if (f instanceof Response) return f;
    const totals = { confirmed: 0, waitlisted: 0, cancelled: 0 };
    const weeks = new Map<string, { weekStart: string; confirmed: number; waitlisted: number; cancelled: number }>();
    for (const r of REGISTRATIONS) {
      if (r.status === "rejected" || !inDates(r.day, f) || !activityOk(activityById(r.activityId), f)) continue;
      const key = weekStart(r.day);
      const row = weeks.get(key) ?? { weekStart: key, confirmed: 0, waitlisted: 0, cancelled: 0 };
      row[r.status] += 1;
      totals[r.status] += 1;
      weeks.set(key, row);
    }
    return ok({ totals, weekly: [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)) }, 200, noStore);
  })),

  http.get(apiUrl("/admin/reports/training-scores"), guarded(async ({ request }) => {
    await delay();
    const f = readFilters(request);
    if (f instanceof Response) return f;
    const scoped = AWARDS.filter((a) => (!f.semesterId || a.semesterId === f.semesterId) && inDates(a.day, f)
      && (!f.organizationId || (a.activityId !== null && activityById(a.activityId).organizationId === f.organizationId)));
    const totals = STUDENTS.flatMap((id) => {
      const awards = scoped.filter((a) => a.studentId === id);
      return awards.length ? [awards.reduce((s,a) => s+a.points,0)] : [];
    });
    const counts = [0, 0, 0, 0, 0];
    for (const t of totals) counts[bandIndex(t)] += 1;
    const sum = totals.reduce((s, t) => s + t, 0);
    return ok({
      ...(f.semesterId ? { semesterId: f.semesterId } : {}),
      totalStudents: STUDENTS.length,
      averageScore: totals.length ? Math.round((sum / totals.length) * 100) / 100 : null,
      coverage: { scored:totals.length,confirmedZero:totals.filter(total => total === 0).length,incomplete:0,unavailable:0,noRecords:STUDENTS.length-totals.length,notAssessed:0 },
      distribution: BANDS.map((range, i) => ({ range, studentCount: counts[i] })),
    }, 200, noStore);
  })),
];
