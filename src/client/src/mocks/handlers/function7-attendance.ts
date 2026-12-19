import { http } from "msw";
import type { components } from "@/types/openapi.gen";
import { ensureManager, scopeOf } from "@/mocks/db/manager-activities";
import { withAuth, type AuthContext } from "@/mocks/handlers/guards";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";

type Schema = components["schemas"];
type Proposal = { registrationId?: string; studentNumber?: string; attendanceState: string; sessionId?: string };
type Row = Schema["AttendancePreview"]["rows"]["items"][number];
type Roster = Schema["AttendanceRoster"]["roster"]["items"][number];
type Preview = {
  data: Schema["AttendancePreview"]; actor: string; inputs: Proposal[];
  activityState: string; activityVersion: number;
  roster: Roster[]; reviewed: Row[]; excluded: Set<string>;
  receipt?: Schema["AttendanceReceipt"]; key?: string;
};

const sessions = new Map<string, Roster["attendanceState"]>();
const previews = new Map<string, Preview>();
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

export function mockAttendanceRows(ctx: AuthContext, activityId: string, sessionId: string): Roster[] {
  const manager = ensureManager(ctx.db);
  return manager.registrations.filter(row => row.activityId === activityId && row.status === "confirmed").map(row => {
    const student = ctx.db.users.find(user => user.id === row.userId);
    return { registrationId: row.id.replace(/^R/, ""), studentNumber: student?.studentNumber ?? row.userId,
      studentName: student?.fullName ?? row.userId, registrationState: "confirmed" as const,
      attendanceState: sessions.get(`${sessionId}:${row.id.replace(/^R/, "")}`) ??
        (row.attended === undefined ? "no_information" : row.attended ? "attended" : "absent") };
  }).sort((a, b) => a.studentNumber.localeCompare(b.studentNumber) || a.registrationId.localeCompare(b.registrationId));
}

export function mockPage<T>(items: T[], request: Request) {
  const query = new URL(request.url).searchParams;
  const page = Math.max(Number(query.get("page")) || 1, 1);
  const limit = Math.min(Math.max(Number(query.get("limit")) || 10, 1), 100);
  return { items: items.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, totalItems: items.length, totalPages: Math.max(1, Math.ceil(items.length / limit)) } };
}

const etag = (data: Preview["data"]) => `"${data.previewId}:${data.revision}"`;

function render(preview: Preview, request: Request, status = 200) {
  const { data, reviewed } = preview;
  const count = (state: Row["disposition"]) => reviewed.filter(row => row.disposition === state).length;
  return ok({ ...data, rows: mockPage(reviewed, status === 201 || request.method === "PATCH" ? new Request(request.url) : request),
    counts: { input: reviewed.length, effective: reviewed.length - count("excluded"), ready: count("ready"),
      unchanged: count("unchanged"), invalid: count("invalid"), conflicting: reviewed.filter(row => row.issues.some(issue => issue.code === "CONFLICTING_ATTENDANCE_STATE")).length,
      duplicate: reviewed.filter(row => row.issues.some(issue => issue.code === "DUPLICATE_ROW")).length } }, status,
  { ...cache, ETag: etag(data), ...(status === 201 ? { Location: `/api/v1/manager/attendance-previews/${data.previewId}` } : {}) });
}

function evaluate(preview: Preview) {
  const { inputs, roster, excluded, data } = preview;
  const matches = inputs.map(input => roster.find(row =>
    input.registrationId ? row.registrationId === input.registrationId : row.studentNumber === input.studentNumber));
  preview.reviewed = inputs.map((input, index) => {
    const rowId = String(index + 1);
    const row = matches[index];
    const proposed = input.attendanceState === "attended" || input.attendanceState === "absent" ? input.attendanceState : undefined;
    const related = row ? inputs.filter((_, i) => matches[i]?.registrationId === row.registrationId && !excluded.has(String(i + 1))) : [];
    const duplication = related.length < 2 ? "" : related.every(item => item.attendanceState === related[0].attendanceState)
      ? "DUPLICATE_ROW" : "CONFLICTING_ATTENDANCE_STATE";
    const duplicate = Boolean(duplication);
    const code = input.sessionId && input.sessionId !== data.sessionId ? "SESSION_MISMATCH" :
      !proposed ? "INVALID_ATTENDANCE_STATE" : input.registrationId !== undefined && !/^[1-9][0-9]{0,18}$/.test(input.registrationId)
        ? "INVALID_IDENTIFIER" : !row ? "STUDENT_NOT_REGISTERED" : duplication;
    const disposition = excluded.has(rowId) ? "excluded" : duplicate ? "conflict" : code ? "invalid" :
      row?.attendanceState === proposed ? "unchanged" : "ready";
    return { rowId, rowNumbers: [index + 1], disposition,
      issues: code && disposition !== "excluded" ? [{ severity: "error", code, message: code }] : [],
      ...(row && (!code || duplicate) ? { registrationId: row.registrationId, currentState: row.attendanceState } : {}),
      ...(proposed ? { proposedState: proposed } : {}) };
  });
}

async function proposal(request: Request): Promise<{ intent: string; rows: Proposal[] } | Response> {
  if (request.headers.get("Content-Type")?.startsWith("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    const intent = form.get("intent");
    if (form.getAll("intent").length !== 1 || form.getAll("file").length !== 1 || typeof intent !== "string" ||
        !file || typeof file === "string") return problem(400, "VALIDATION_FAILED");
    if (!file.name.toLowerCase().endsWith(".csv")) return problem(400, "UNSUPPORTED_FILE");
    const [head, ...lines] = (await file.text()).trim().replace(/^\uFEFF/, "").split(/\r?\n/);
    if (!/^studentNumber,attendanceState(?:,sessionId)?$/i.test(head)) return problem(400, "VALIDATION_FAILED");
    return { intent, rows: lines.map(line => {
      const [studentNumber, attendanceState = "", sessionId] = line.split(",").map(value => value.trim());
      return { studentNumber, attendanceState: attendanceState.toLowerCase(), sessionId };
    }) };
  }
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return problem(415, "UNSUPPORTED_MEDIA_TYPE");
  const body = await request.json();
  if (!Array.isArray(body?.rows) || body.rows.some((row: Proposal) =>
    typeof row?.registrationId !== "string" || row.studentNumber !== undefined)) return problem(400, "VALIDATION_FAILED");
  return body;
}

const activityPath = "/manager/activities/:activityId/sessions/:sessionId/attendance";
const previewPath = "/manager/attendance-previews/:previewId";

function locate(ctx: AuthContext, id: string) {
  const preview = previews.get(id);
  return preview?.actor === ctx.user.id && activityFrom(ctx, preview.data.activityId) ? preview : null;
}

function precondition(preview: Preview, request: Request) {
  const match = request.headers.get("If-Match");
  if (!match) return problem(428, "PRECONDITION_REQUIRED");
  if (match !== etag(preview.data)) return problem(412, "PRECONDITION_FAILED");
  if (preview.data.state === "cancelled") return problem(409, "INVALID_STATE");
  if (preview.data.state === "review" && Date.parse(preview.data.expiresAt) <= Date.now()) return problem(409, "IMPORT_EXPIRED");
  return null;
}

function activityChanged(preview: Preview, ctx: AuthContext) {
  const activity = activityFrom(ctx, preview.data.activityId);
  return activity?.status !== preview.activityState || activity?.version !== preview.activityVersion;
}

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
  http.post(apiUrl(`${activityPath}/previews`), withMockAttendance(async ({ params, request }, ctx) => {
    const activityId = String(params.activityId);
    const sessionId = String(params.sessionId);
    const activity = activityFrom(ctx, activityId);
    if (!activity?.sessions.some(session => session.sessionId === sessionId)) return problem(404, "NOT_FOUND");
    if (activityId === "ACT-RESTRICTED" || activity.sessions.length !== 1) return problem(409, "ATTENDANCE_EVIDENCE_UNAVAILABLE");
    const body = await proposal(request);
    if (body instanceof Response) return body;
    if (!body || !["record", "correct"].includes(body.intent) || !Array.isArray(body.rows) || !body.rows.length) return problem(400, "VALIDATION_FAILED");
    if (body.intent === "correct" || ["draft", "cancelled"].includes(activity.status)) return problem(409, "INVALID_STATE");
    const previewId = crypto.randomUUID();
    const data: Preview["data"] = {
      previewId, activityId, sessionId, state: "review", revision: "1", intent: "record",
      expiresAt: new Date(Date.now() + 30 * 60000).toISOString(),
      counts: { input: 0, effective: 0, ready: 0, unchanged: 0, invalid: 0, duplicate: 0, conflicting: 0 },
      rows: mockPage([], new Request(request.url)),
    };
    const preview = { data, actor: ctx.user.id, inputs: body.rows, activityState: activity.status, activityVersion: activity.version,
      roster: mockAttendanceRows(ctx, activityId, sessionId), reviewed: [], excluded: new Set<string>() };
    evaluate(preview);
    previews.set(previewId, preview);
    return render(preview, request, 201);
  })),
  http.get(apiUrl(previewPath), withMockAttendance(({ params, request }, ctx) => {
    const preview = locate(ctx, String(params.previewId));
    return preview ? render(preview, request) : problem(404, "NOT_FOUND");
  })),
  http.patch(apiUrl(previewPath), withMockAttendance(async ({ params, request }, ctx) => {
    const preview = locate(ctx, String(params.previewId));
    if (!preview) return problem(404, "NOT_FOUND");
    const invalid = precondition(preview, request);
    if (invalid) return invalid;
    if (preview.receipt) return problem(409, "ALREADY_CONFIRMED");
    if (activityChanged(preview, ctx)) return problem(409, "STALE_PREVIEW");
    const body = await request.json() as Schema["AttendanceRepair"];
    const edits = body.edits ?? [];
    const excluded = body.excludeRowIds ?? [];
    if (edits.some(edit => (edit.registrationId === undefined) === (edit.studentNumber === undefined))) {
      return problem(400, "VALIDATION_FAILED");
    }
    if ([...edits.map(edit => edit.rowId), ...excluded].some(id => !preview.reviewed.some(row => row.rowId === id))) {
      return problem(422, "VALIDATION_FAILED");
    }
    for (const edit of edits) {
      preview.inputs[Number(edit.rowId) - 1] = edit;
      preview.excluded.delete(edit.rowId);
    }
    for (const id of excluded) preview.excluded.add(id);
    preview.roster = mockAttendanceRows(ctx, preview.data.activityId, preview.data.sessionId);
    preview.data.revision = String(Number(preview.data.revision) + 1);
    evaluate(preview);
    return render(preview, request);
  })),
  http.delete(apiUrl(previewPath), withMockAttendance(({ params, request }, ctx) => {
    const preview = locate(ctx, String(params.previewId));
    if (!preview) return problem(404, "NOT_FOUND");
    const invalid = precondition(preview, request);
    if (invalid) return invalid;
    if (preview.receipt) return problem(409, "ALREADY_CONFIRMED");
    preview.data.state = "cancelled";
    return ok({ status: "cancelled" }, 200, cache);
  })),
  http.post(apiUrl(`${previewPath}/confirm`), withMockAttendance(async ({ params, request }, ctx) => {
    const preview = locate(ctx, String(params.previewId));
    if (!preview) return problem(404, "NOT_FOUND");
    const invalid = precondition(preview, request);
    if (invalid) return invalid;
    const body = await request.json() as Schema["ConfirmAttendancePreview"];
    const ids = new Set(body.rowIds);
    if (!ids.size || ids.size !== body.rowIds?.length) return problem(400, "VALIDATION_FAILED");
    const key = JSON.stringify([[...ids].sort(), body.reason?.trim() ?? ""]);
    if (preview.receipt) return preview.key === key ? ok(preview.receipt, 200, cache) : problem(409, "ALREADY_CONFIRMED");
    if (activityChanged(preview, ctx)) return problem(409, "STALE_PREVIEW");
    const rows = preview.reviewed.filter(row => ids.has(row.rowId));
    if (rows.length !== ids.size || rows.some(row => !["ready", "unchanged"].includes(row.disposition))) return problem(422, "VALIDATION_FAILED");
    const roster = mockAttendanceRows(ctx, preview.data.activityId, preview.data.sessionId);
    if (rows.some(row => roster.find(current => current.registrationId === row.registrationId)?.attendanceState !== row.currentState)) {
      return problem(409, "STALE_PREVIEW");
    }
    const resultRows = rows.map(row => {
      const state = row.proposedState!;
      if (row.disposition === "ready") sessions.set(`${preview.data.sessionId}:${row.registrationId}`, state);
      return { rowId: row.rowId, outcome: row.disposition === "ready" ? "applied" as const : "unchanged" as const,
        resultingAttendanceState: state };
    });
    preview.data.state = "confirmed";
    preview.key = key;
    preview.receipt = { previewId: preview.data.previewId, confirmedAt: new Date().toISOString(), resultRows,
      ...(resultRows.some(row => row.outcome === "applied") ? { auditRef: preview.data.previewId } : {}) };
    return ok(preview.receipt, 200, cache);
  })),
];
