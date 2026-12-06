import { http } from "msw";
import type { components } from "@/types/openapi.gen";
import { ensureManager, scopeOf } from "@/mocks/db/manager-activities";
import type { AuthContext } from "@/mocks/handlers/guards";
import { mockPage, withMockAttendance } from "@/mocks/handlers/function7-attendance";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl } from "@/mocks/utils/shape";

type Schema = components["schemas"];
type Student = Schema["UC21Student"];
type Operation = Schema["UC21Operation"];
type List = { revision: number; saved: boolean; ids: string[] };
type Receipt = Schema["UC21Receipt"];
type Draft = {
  id: string; owner: string; activityId: string; sessionId: string; version: number; base: number;
  operation: Operation; ids: string[]; excluded: string[]; expiresAt: string;
  cancelled?: boolean; result?: { key: string; receipt: Receipt };
};
const date = Date.now();
const day = 86_400_000;
const fixtures = [
  { id: "UC21-B2-OUTREACH", title: "Community outreach", completion: new Date(date - 7 * day).toISOString(), sessions: ["810", "811"], owner: "user-002", organization: "1" },
  { id: "UC21-B2-WORKSHOP", title: "Lab workshop", completion: new Date(date - 2 * day).toISOString(), sessions: ["820"], owner: "user-002", organization: "1" },
  { id: "UC21-B2-LEGACY", title: "Legacy activity", completion: null, sessions: ["830"], owner: "user-002", organization: "1" },
  { id: "UC21-B2-OTHER", title: "Restricted workshop", completion: new Date(date - day).toISOString(), sessions: ["840"], owner: "user-003", organization: "2" },
];
type Fixture = typeof fixtures[number];
const registered: Record<string, Student[]> = {
  "810": [
    { registrationId: "1", studentNumber: "23127001", studentName: "Student One" },
    { registrationId: "2", studentNumber: "23127002", studentName: "Student Two" },
    { registrationId: "3", studentNumber: "23127003", studentName: "Student Three" },
  ],
  "811": [{ registrationId: "2", studentNumber: "23127002", studentName: "Student Two" }],
  "820": Array.from({ length: 12 }, (_, index) => ({
    registrationId: String(index + 20), studentNumber: String(23127020 + index), studentName: "Workshop student " + (index + 1),
  })),
};
const lists = new Map<string, List>();
const drafts = new Map<string, Draft>();
const deletions = new Map<string, Receipt>();
const headers = { "Cache-Control": "no-store" };
const error = (status: number, code: string) => fail(status, code, code, undefined, headers);
const unknown = () => error(404, "NOT_FOUND");
const state = (list: List): Schema["UC21ListState"] => !list.saved ? "missing" : list.ids.length ? "saved_nonempty" : "saved_empty";
const current = (id: string): List => lists.get(id) ?? { revision: 0, saved: false, ids: [] };
const sessionEtag = (activityId: string, id: string) => `"attendance-list:${activityId}:${id}:${current(id).revision}"`;
const draftEtag = (draft: Draft) => `"${draft.id}:${draft.version}"`;
const operations = (list: List): Operation[] => list.saved ? ["add", "remove", "replace"] : ["create"];
const isOperation = (value: unknown): value is Operation => value === "create" || value === "add" || value === "remove" || value === "replace";

export function resetAttendanceListMock() {
  lists.clear(); drafts.clear(); deletions.clear();
}

function scoped(ctx: AuthContext) {
  const scope = scopeOf(ensureManager(ctx.db), ctx.user.id);
  return fixtures.filter(fixture => scope.organizationIds.includes(fixture.organization) && (scope.office || fixture.owner === ctx.user.id));
}

function roster(sessionId: string) {
  return registered[sessionId] ?? [];
}

function summary(fixture: Fixture): Schema["UC21ActivitySummary"] {
  const savedSessions = fixture.sessions.filter(id => current(id).saved).length;
  const initialDeadlineAt = fixture.completion ? new Date(Date.parse(fixture.completion) + 5 * day).toISOString() : null;
  return {
    activityId: fixture.id, title: fixture.title, categoryId: "1", organizationName: "Student Activities",
    completedAt: fixture.completion, initialDeadlineAt,
    initialOverdue: !!initialDeadlineAt && Date.parse(initialDeadlineAt) < Date.now(),
    resultState: savedSessions === fixture.sessions.length ? "pending_verification" : "incomplete_attendance",
    progress: { savedSessions, totalSessions: fixture.sessions.length }, latestVersion: null,
  };
}

function card(id: string, index: number): Schema["UC21SessionCard"] {
  const list = current(id);
  return { sessionId: id, startsAt: new Date(date - (9 - index) * day).toISOString(),
    endsAt: new Date(date - (9 - index) * day + 3_600_000).toISOString(), location: "Hall A",
    registeredCount: id === "830" ? null : roster(id).length, attendedCount: list.saved ? list.ids.length : null,
    listState: state(list), registrationEvidenceAvailable: id !== "830" };
}

function getDraft(ctx: AuthContext, id: string) {
  const draft = drafts.get(id);
  return draft && draft.owner === ctx.user.id && scoped(ctx).some(item => item.id === draft.activityId) ? draft : undefined;
}

function match(request: Request, etag: string) {
  const sent = request.headers.get("If-Match");
  return !sent ? error(428, "PRECONDITION_REQUIRED") : sent !== etag ? error(412, "PRECONDITION_FAILED") : null;
}

function evaluate(draft: Draft) {
  const students = roster(draft.sessionId);
  const byId = new Map(students.map(student => [student.registrationId, student]));
  const list = current(draft.sessionId);
  const before = new Set(list.ids);
  const after = new Set(draft.operation === "replace" || draft.operation === "create" ? [] : list.ids);
  const seen = new Set<string>();
  const counts = { submitted: draft.ids.length, duplicatesSkipped: 0, invalid: 0, alreadyPresent: 0, nonmatching: 0, excluded: 0,
    added: 0, removed: 0, finalCount: 0 };
  const rows: Schema["UC21InputRow"][] = draft.ids.map((id, index) => {
    const rowId = String(index + 1);
    const student = byId.get(id);
    let disposition: Schema["UC21InputRow"]["disposition"] = "accepted";
    if (draft.excluded.includes(rowId)) { disposition = "excluded"; counts.excluded++; }
    else if (!student) { disposition = "invalid"; counts.invalid++; }
    else if (seen.has(id)) { disposition = "duplicate"; counts.duplicatesSkipped++; }
    else if (draft.operation === "add" && before.has(id)) { disposition = "already_present"; counts.alreadyPresent++; }
    else if (draft.operation === "remove" && !after.delete(id)) { disposition = "no_match"; counts.nonmatching++; }
    else if (draft.operation !== "remove") after.add(id);
    seen.add(id);
    return { kind: "input", rowId, rowNumber: index + 1, studentNumber: student?.studentNumber ?? null,
      disposition, reasonCode: disposition === "accepted" ? null : disposition, ...(student ? { student } : {}) };
  });
  const added = [...after].filter(id => !before.has(id));
  const removed = list.ids.filter(id => !after.has(id));
  counts.added = added.length; counts.removed = removed.length; counts.finalCount = after.size;
  return { byId, counts, rows, added, removed, final: [...after], list,
    requiresDestructiveAcknowledgement: draft.operation === "replace" || removed.length > 0 };
}

function render(request: Request, draft: Draft, status = 200) {
  const e = evaluate(draft);
  const requested = new URL(request.url).searchParams.get("view");
  const view = requested === "added" || requested === "removed" || requested === "final" ? requested : "input";
  const rows: Schema["UC21Preview"]["items"] = view === "input" ? e.rows : e[view].flatMap(id => {
    const student = e.byId.get(id);
    return student ? [{ kind: view, student }] : [];
  });
  const stage = draft.result ? "applied" : draft.cancelled ? "cancelled" : Date.parse(draft.expiresAt) <= Date.now() ? "expired" : "review";
  const data: Schema["UC21Preview"] = { previewId: draft.id, activityId: draft.activityId, sessionId: draft.sessionId,
    source: "manual", state: stage, operation: draft.operation, applicableOperations: operations(e.list), expiresAt: draft.expiresAt,
    summary: e.counts, canSave: stage === "review" && e.counts.invalid === 0 && e.list.revision === draft.base,
    requiresDestructiveAcknowledgement: e.requiresDestructiveAcknowledgement, requiresReason: false, view, ...mockPage(rows, request) };
  return ok(data, status, { ...headers, ETag: draftEtag(draft),
    ...(status === 201 ? { Location: "/api/v1/manager/attendance-result/previews/" + draft.id } : {}) });
}

function sessionOf(ctx: AuthContext, activityId: string, id: string) {
  const activity = scoped(ctx).find(item => item.id === activityId);
  return activity?.sessions.includes(id) ? activity : undefined;
}

const root = "/manager/attendance-result";
const activityPath = root + "/activities/:activityId";
const sessionPath = activityPath + "/sessions/:sessionId";
const draftPath = root + "/previews/:draftId";

export const function7AttendanceListHandlers = [
  http.get(apiUrl(root + "/activities"), withMockAttendance(({ request }, ctx) => {
    const q = new URL(request.url).searchParams;
    const rows = scoped(ctx).map(summary).filter(row =>
      (!q.get("q") || row.title.toLowerCase().includes(q.get("q")!.toLowerCase())) &&
      (!q.get("categoryId") || row.categoryId === q.get("categoryId")) &&
      (!q.get("resultState") || row.resultState === q.get("resultState")) &&
      (!q.get("initialOverdue") || String(row.initialOverdue) === q.get("initialOverdue")))
      .sort((a, b) => (a.completedAt ?? "\uffff").localeCompare(b.completedAt ?? "\uffff") || a.activityId.localeCompare(b.activityId));
    return ok(mockPage(rows, request), 200, headers);
  })),
  http.get(apiUrl(activityPath), withMockAttendance(({ params }, ctx) => {
    const fixture = scoped(ctx).find(item => item.id === params.activityId);
    if (!fixture) return unknown();
    const activity = summary(fixture);
    return ok({ activity, sessions: fixture.sessions.map((id, i) => card(id, i)),
      blockers: [...(!activity.completedAt ? ["COMPLETION_UNAVAILABLE", "REGISTRATION_EVIDENCE_UNAVAILABLE"] : []),
        ...(activity.progress.savedSessions < activity.progress.totalSessions ? ["INCOMPLETE_ATTENDANCE"] : [])] }, 200, headers);
  })),
  http.get(apiUrl(sessionPath), withMockAttendance(({ params, request }, ctx) => {
    const activityId = String(params.activityId), id = String(params.sessionId);
    const fixture = sessionOf(ctx, activityId, id);
    if (!fixture) return unknown();
    const search = new URL(request.url).searchParams;
    const list = current(id);
    const rows = roster(id).filter(student => (search.get("view") === "registered" || list.ids.includes(student.registrationId)) &&
      (!search.get("q") || `${student.studentNumber} ${student.studentName}`.toLowerCase().includes(search.get("q")!.toLowerCase())))
      .map(student => ({ student, inList: list.ids.includes(student.registrationId), registrationEligible: true }));
    return ok({ activityId, session: card(id, fixture.sessions.indexOf(id)), ...mockPage(rows, request) }, 200,
      { ...headers, ETag: sessionEtag(activityId, id) });
  })),
  http.post(apiUrl(sessionPath + "/previews"), withMockAttendance(async ({ params, request }, ctx) => {
    const activityId = String(params.activityId), id = String(params.sessionId);
    if (!sessionOf(ctx, activityId, id)) return unknown();
    if (id === "830") return error(409, "ATTENDANCE_EVIDENCE_UNAVAILABLE");
    const payload = await request.json().catch(() => null) as Schema["UC21ManualDraft"] | null;
    const list = current(id);
    if (!payload || !isOperation(payload.operation) || !Array.isArray(payload.registrationIds)
      || payload.registrationIds.some(row => typeof row !== "string" || !/^[1-9][0-9]*$/.test(row))) return error(400, "VALIDATION_FAILED");
    if (!operations(list).includes(payload.operation)) return error(409, "INVALID_STATE");
    const draft: Draft = { id: crypto.randomUUID(), owner: ctx.user.id, activityId, sessionId: id, version: 1, base: list.revision,
      operation: payload.operation, ids: payload.registrationIds, excluded: [], expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() };
    drafts.set(draft.id, draft);
    return render(request, draft, 201);
  })),
  http.get(apiUrl(draftPath), withMockAttendance(({ params, request }, ctx) => {
    const draft = getDraft(ctx, String(params.draftId));
    return draft ? render(request, draft) : unknown();
  })),
  http.patch(apiUrl(draftPath), withMockAttendance(async ({ params, request }, ctx) => {
    const draft = getDraft(ctx, String(params.draftId));
    if (!draft) return unknown();
    const reject = match(request, draftEtag(draft));
    if (reject) return reject;
    const list = current(draft.sessionId);
    if (draft.cancelled || draft.result) return error(409, "INVALID_STATE");
    if (Date.parse(draft.expiresAt) <= Date.now()) return error(409, "IMPORT_EXPIRED");
    if (draft.base !== list.revision) return error(409, "STALE_PREVIEW");
    const payload = await request.json().catch(() => null) as Schema["UC21PreviewUpdate"] | null;
    if (!payload) return error(400, "VALIDATION_FAILED");
    if (payload.operation && !operations(list).includes(payload.operation)) return error(409, "INVALID_STATE");
    const excluded = payload.excludeRowIds ?? [];
    const repairs = payload.repairs ?? [];
    if ([...excluded, ...repairs.map(row => row.rowId)].some(id => !draft.ids.some((_, i) => String(i + 1) === id))) {
      return error(422, "VALIDATION_FAILED");
    }
    for (const repair of repairs) {
      const student = roster(draft.sessionId).find(row => row.studentNumber === repair.studentNumber);
      draft.ids[Number(repair.rowId) - 1] = student?.registrationId ?? "";
      draft.excluded = draft.excluded.filter(id => id !== repair.rowId);
    }
    if (payload.operation) draft.operation = payload.operation;
    draft.excluded = [...new Set([...draft.excluded, ...excluded])];
    draft.version++;
    return render(request, draft);
  })),
  http.delete(apiUrl(draftPath), withMockAttendance(({ params, request }, ctx) => {
    const draft = getDraft(ctx, String(params.draftId));
    if (!draft) return unknown();
    const reject = match(request, draftEtag(draft));
    if (reject) return reject;
    if (draft.cancelled || draft.result) return error(409, "INVALID_STATE");
    draft.cancelled = true;
    return ok({ status: "cancelled" }, 200, headers);
  })),
  http.post(apiUrl(draftPath + "/confirm"), withMockAttendance(async ({ params, request }, ctx) => {
    const draft = getDraft(ctx, String(params.draftId));
    if (!draft) return unknown();
    const reject = match(request, draftEtag(draft));
    if (reject) return reject;
    const payload = await request.json().catch(() => null) as Schema["UC21Confirmation"] | null;
    if (payload?.confirmed !== true) return error(422, "VALIDATION_FAILED");
    const key = JSON.stringify([payload.acknowledgeDestructive === true, payload.reason?.trim() ?? null]);
    if (draft.result) return draft.result.key === key ? ok(draft.result.receipt, 200, headers) : error(409, "ALREADY_CONFIRMED");
    if (draft.cancelled) return error(409, "INVALID_STATE");
    if (Date.parse(draft.expiresAt) <= Date.now()) return error(409, "IMPORT_EXPIRED");
    const e = evaluate(draft);
    if (draft.base !== e.list.revision) return error(409, "STALE_PREVIEW");
    if (e.counts.invalid || (e.requiresDestructiveAcknowledgement && !payload.acknowledgeDestructive)) return error(422, "VALIDATION_FAILED");
    const unchanged = e.list.saved && !e.added.length && !e.removed.length;
    const saved = { revision: e.list.revision + Number(!unchanged), saved: true, ids: e.final };
    lists.set(draft.sessionId, saved);
    const receipt: Receipt = { activityId: draft.activityId, sessionId: draft.sessionId, operation: draft.operation, unchanged,
      listState: state(saved), listRevision: String(saved.revision), added: e.added.length, removed: e.removed.length,
      finalCount: saved.ids.length, auditId: unchanged ? null : String(saved.revision) };
    draft.result = { key, receipt };
    return ok(receipt, 200, headers);
  })),
  http.post(apiUrl(sessionPath + "/delete-list"), withMockAttendance(async ({ params, request }, ctx) => {
    const activityId = String(params.activityId), id = String(params.sessionId);
    if (!sessionOf(ctx, activityId, id)) return unknown();
    const payload = await request.json().catch(() => null) as Schema["UC21DestructiveConfirmation"] | null;
    if (payload?.confirmed !== true) return error(422, "VALIDATION_FAILED");
    const key = JSON.stringify([ctx.user.id, id, request.headers.get("If-Match"), payload.reason?.trim() ?? null]);
    const replay = deletions.get(key);
    if (replay) return ok(replay, 200, headers);
    const reject = match(request, sessionEtag(activityId, id));
    if (reject) return reject;
    const list = current(id);
    if (!list.saved) return error(409, "INVALID_STATE");
    const next = { revision: list.revision + 1, saved: false, ids: [] };
    lists.set(id, next);
    const receipt: Receipt = { activityId, sessionId: id, operation: "delete", unchanged: false, listState: "missing",
      listRevision: String(next.revision), added: 0, removed: list.ids.length, finalCount: null, auditId: String(next.revision) };
    deletions.set(key, receipt);
    return ok(receipt, 200, headers);
  })),
];
