import { http } from "msw";
import type { components } from "@/types/openapi.gen";
import { ensureManager, scopeOf } from "@/mocks/db/manager-activities";
import { withAuth, type AuthContext } from "@/mocks/handlers/guards";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";

type Schema = components["schemas"];
type Roster = Schema["AttendanceRoster"]["roster"]["items"][number];
const cache = { "Cache-Control": "no-store" };
const problem = (status: number, code: string) => fail(status, code, code, undefined, cache);
const activityFrom = (ctx: AuthContext, activityId: string) => {
  const manager = ensureManager(ctx.db);
  const scope = scopeOf(manager, ctx.user.id);
  return manager.activities.find(activity => activity.activityId === activityId &&
    scope.organizationIds.includes(activity.organizationId) &&
    (scope.office || manager.links.includes(`${ctx.user.id}|${activityId}`)));
};
export const mockAttendanceActivity = activityFrom;

type Handler = Parameters<typeof withAuth>[0];
export const withMockAttendance = (handler: Handler) => withAuth((info, ctx) => {
  if (!permissionsOf(ctx.db, ctx.user).includes("attendance.record")) return problem(403, "FORBIDDEN");
  return handler(info, ctx);
}, { requireRole: "manager" });

export function mockAttendanceRows(ctx: AuthContext, activityId: string, _sessionId: string): Roster[] {
  const manager = ensureManager(ctx.db);
  return manager.registrations.filter(row => row.activityId === activityId && row.status === "confirmed").map<Roster>(row => {
    const student = ctx.db.users.find(user => user.id === row.userId);
    return { registrationId: row.id.replace(/^R/, ""), studentNumber: student?.studentNumber ?? row.userId,
      studentName: student?.fullName ?? row.userId, registrationState: "confirmed",
      attendanceState: row.attended === undefined ? "no_information" : row.attended ? "attended" : "absent" };
  }).sort((a, b) => a.studentNumber.localeCompare(b.studentNumber) || a.registrationId.localeCompare(b.registrationId));
}

export function mockPage<T>(items: T[], request: Request) {
  const query = new URL(request.url).searchParams;
  const page = Math.max(Number(query.get("page")) || 1, 1);
  const limit = Math.min(Math.max(Number(query.get("limit")) || 10, 1), 100);
  return { items: items.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, totalItems: items.length, totalPages: Math.max(1, Math.ceil(items.length / limit)) } };
}

const activityPath = "/manager/activities/:activityId/sessions/:sessionId/attendance";
const previewPath = "/manager/attendance-previews/:previewId";

export const function7AttendanceHandlers = [
  http.get(apiUrl(activityPath), withMockAttendance(({ params, request }, ctx) => {
    const activityId = String(params.activityId);
    const sessionId = String(params.sessionId);
    const activity = activityFrom(ctx, activityId);
    if (!activity?.sessions.some(session => session.sessionId === sessionId)) return problem(404, "NOT_FOUND");
    const supported = activityId !== "ACT-RESTRICTED" && activity.sessions.length === 1;
    const query = new URL(request.url).searchParams;
    const q = query.get("q")?.toLowerCase();
    const state = query.get("attendanceState");
    const rows = supported ? mockAttendanceRows(ctx, activityId, sessionId).filter(row =>
      (!state || state === row.attendanceState) && (!q || `${row.studentName} ${row.studentNumber}`.toLowerCase().includes(q))) : [];
    return ok({ activityId, sessionId, activityState: activity.status, evidenceStatus: supported ? "supported" : "unavailable",
      blockers: supported ? [] : ["ATTENDANCE_EVIDENCE_UNAVAILABLE"], roster: mockPage(rows, request) } satisfies Schema["AttendanceRoster"], 200, cache);
  })),
  // The revised attendee-list API owns all new writes. This mock has no
  // persisted legacy previews to read, cancel or confirm.
  http.post(apiUrl(`${activityPath}/previews`), withMockAttendance(({ params }, ctx) => {
    const activity = activityFrom(ctx, String(params.activityId));
    if (!activity?.sessions.some(session => session.sessionId === String(params.sessionId))) return problem(404, "NOT_FOUND");
    return problem(409, "INVALID_STATE");
  })),
  http.get(apiUrl(previewPath), withMockAttendance(() => problem(404, "NOT_FOUND"))),
  http.patch(apiUrl(previewPath), withMockAttendance(() => problem(404, "NOT_FOUND"))),
  http.delete(apiUrl(previewPath), withMockAttendance(() => problem(404, "NOT_FOUND"))),
  http.post(apiUrl(`${previewPath}/confirm`), withMockAttendance(() => problem(404, "NOT_FOUND"))),
];
