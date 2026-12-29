import { http, type HttpResponseResolver } from "msw";
import { withAuth, type AuthContext } from "@/mocks/handlers/guards";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";
import type { components } from "@/types/openapi.gen";

type Detail = components["schemas"]["ParticipationHistoryDetail"];
type Semester = components["schemas"]["Function7SemesterRef"];

const headers = { "Cache-Control": "no-store" };
const problem = (status: number, code: string) => fail(status, code, code, undefined, headers);
const wrongMethod = () => fail(405, "METHOD_NOT_ALLOWED", "Use GET", undefined, { ...headers, Allow: "GET" });
export const mockStudentSemesters: Semester[] = [
  { semesterId: "20262", academicYear: "2026-2027", name: "Q1/2027", startsOn: "2027-02-01", endsOn: "2027-06-30" },
  { semesterId: "20261", academicYear: "2026-2027", name: "Q3/2026", startsOn: "2026-09-01", endsOn: "2027-01-31" },
];

function entry(id: string, title: string, outcome: Detail["outcome"], extra: Partial<Detail> = {}): Detail {
  const completedAt = "2026-12-04T03:00:00.000Z";
  return {
    registrationId: id, activity: { activityId: `HISTORY-${id}`, title, completedAt, scoringSemesterId: "20261" },
    scheduleTimes: [{sessionId:"1",startsAt:"2026-12-04T01:00:00Z",endsAt:completedAt}],
    semesterIds: ["20261"], outcome, corrected: false, deadlineAt: "2026-12-09T03:00:00.000Z",
    verifiedAt: outcome === "verified" ? completedAt : null, integrityIssue: null, officialVersion: null,
    attendance: { countedSessions: outcome === "not_eligible" ? 0 : 1, minimumAttendedSessions: 1 }, ...extra,
  };
}

const ownFixture = [
  entry("106", "Research skills workshop", "pending_verification"),
  entry("104", "Community service day – Sinh hoạt", "verified", {
    officialVersion: { version: 1, confirmedAt: "2026-12-05T03:00:00.000Z", state: "pending_reconfirmation" },
  }),
  entry("103", "Campus cleanup", "not_eligible", { corrected: true }),
  entry("102", "Mentoring programme", null, { integrityIssue: "MISSING_VERIFIED_PARTICIPATION" }),
  entry("101", "Open participation week", null, { dependencyCode: "ATTENDANCE_EVIDENCE_UNAVAILABLE",
    semesterIds: ["20261", "20262"], attendance: { countedSessions: null, minimumAttendedSessions: null } }),
  entry("105", "Library orientation", "overdue", {
    activity: { activityId: "HISTORY-105", title: "Library orientation", completedAt: "2026-11-25T03:00:00.000Z", scoringSemesterId: "20261" },
    deadlineAt: "2026-11-30T03:00:00.000Z",
  }),
];
const historyFor = (subject: string) => subject === "user-001" ? ownFixture
  : subject === "user-004" ? [entry("201", "Private second-student activity", "verified")] : [];

function student(handler: (info: Parameters<HttpResponseResolver>[0], context: AuthContext) => Response, lookup = false) {
  return withAuth((info, ctx) => {
    const permissions = permissionsOf(ctx.db, ctx.user);
    if (!permissions.includes("participation.read_own") && !(lookup && permissions.includes("score.read_own"))) {
      return problem(403, "FORBIDDEN");
    }
    return handler(info, ctx);
  }, { requireRole: "student" });
}

const listPath = "/participation/me";
const semestersPath = "/training-scores/me/semesters";
export const function7HistoryHandlers = [
  http.get(apiUrl(listPath), student(({ request }, { user }) => {
    const query = new URL(request.url).searchParams;
    const semester = query.get("semesterId");
    const activity = query.get("activityId");
    const ids = query.get("semesterIds");
    const q = query.get("q");
    const fold=(v:string)=>v.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/đ/g,"d");
    const pageValue = query.get("page") || "1";
    const limitValue = query.get("limit") || "10";
    const page = Number(pageValue);
    const limit = Number(limitValue);
    if ([...query.keys()].some(key => !["semesterId", "semesterIds", "activityId", "q", "page", "limit"].includes(key) || query.getAll(key).length !== 1) ||
      !/^\d+$/.test(pageValue) || !/^\d+$/.test(limitValue) ||
      !Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
      page > 1_000_000 || (semester !== null && (!/^[1-9][0-9]{0,9}$/.test(semester) || Number(semester) > 2147483647)) ||
      (activity !== null && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(activity)) ||
      (ids !== null && (semester !== null || ids.length > 1099 || !ids.split(",").every(id=>/^[1-9][0-9]{0,9}$/.test(id)&&Number(id)<=2147483647))) ||
      (q !== null && (!q.trim() || q.length>120 || /[\u0000-\u001f\u007f]/.test(q)))) {
      return problem(400, "VALIDATION_FAILED");
    }
    const rows = historyFor(user.id).filter(row => (!semester || row.semesterIds.includes(semester)) &&
      (!activity || row.activity.activityId === activity) && (!ids || row.semesterIds.some(id=>ids.split(",").includes(id))) &&
      (!q || [row.activity.title,row.activity.activityId].some(v=>fold(v).includes(fold(q.trim())))));
    const items = rows.slice((page - 1) * limit, page * limit).map(
      ({ attendance: _attendance, ...item }) => item);
    return ok({ items, pagination: { page, limit, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) } }, 200, headers);
  })),
  http.get(apiUrl(`${listPath}/:registrationId`), student(({ params, request }, { user }) => {
    const id = String(params.registrationId);
    if (new URL(request.url).search || !/^[1-9][0-9]{0,18}$/.test(id) ||
      (id.length === 19 && id > "9223372036854775807")) return problem(400, "VALIDATION_FAILED");
    const row = historyFor(user.id).find(item => item.registrationId === id);
    return row ? ok(row, 200, headers) : problem(404, "NOT_FOUND");
  })),
  http.get(apiUrl(semestersPath), student(({ request }) => {
    const query = new URL(request.url).searchParams;
    const year = query.get("academicYear");
    if ([...query.keys()].some(key => key !== "academicYear") || query.getAll("academicYear").length > 1 ||
      (year !== null && (!/^\d{4}-\d{4}$/.test(year) || Number(year.slice(0, 4)) + 1 !== Number(year.slice(5))))) {
      return problem(400, "VALIDATION_FAILED");
    }
    return ok({ items: mockStudentSemesters.filter(row => !year || row.academicYear === year) }, 200, headers);
  }, true)),
  http.all(apiUrl(listPath), wrongMethod),
  http.all(apiUrl(`${listPath}/:registrationId`), wrongMethod),
  http.all(apiUrl(semestersPath), wrongMethod),
];
