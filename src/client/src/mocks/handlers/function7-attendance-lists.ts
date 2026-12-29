import { http } from "msw";
import type { components, operations } from "@/types/openapi.gen";
import { officialConfirmationMockActivityId } from "@/mocks/db/function7-verification";
import { ensureManager, scopeOf } from "@/mocks/db/manager-activities";
import { withAuth, type AuthContext } from "@/mocks/handlers/guards";
import { mockPage, withMockAttendance } from "@/mocks/handlers/function7-attendance";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";
import { mockParticipationPdf } from "@/mocks/utils/participation-pdf";
import { parseMockAttendanceFile } from "./function7-attendance-upload";

type Schema = components["schemas"];
type Student = Schema["UC21Student"];
type Operation = Schema["UC21Operation"];
type List = { revision: number; saved: boolean; ids: string[] };
type Receipt = Schema["UC21Receipt"];
type HistoryEvent = Schema["UC21OperationEvent"];
type Version = Omit<Schema["UC21Version"], "pagination">;
type VersionResult = Schema["UC21VersionResult"];
type ScoringPublication = operations["publishActivityTrainingPolicy"]["requestBody"]["content"]["application/json"];
type Input = { registrationId?: string; studentNumber?: string; excluded?: boolean };
type Draft = {
  id: string; owner: string; activityId: string; sessionId: string; version: number; before: List;
  source: Schema["UC21Preview"]["source"]; operation: Operation | null; inputs: Input[]; expiresAt: string;
  cancelled?: boolean; result?: { key: string; receipt: Receipt };
};
const date = Date.now();
const day = 86_400_000;
const independentRegistrationId = "62";
const fixtures = [
  { id: "UC21-B2-OUTREACH", title: "Community outreach", completion: new Date(date - 7 * day).toISOString(), sessions: ["810", "811"], owner: "user-002", organization: "1" },
  { id: "UC21-B2-WORKSHOP", title: "Lab workshop", completion: new Date(date - 2 * day).toISOString(), sessions: ["820"], owner: "user-002", organization: "1" },
  { id: "UC21-B2-LEGACY", title: "Legacy activity", completion: null, sessions: ["830"], owner: "user-002", organization: "1" },
  { id: "UC21-B3-VERIFIED", title: "Verified attendance fixture", completion: new Date(date - day).toISOString(), sessions: ["850"], owner: "user-002", organization: "1" },
  { id: officialConfirmationMockActivityId, title: "Official confirmation fixture", completion: new Date(date - 3 * day).toISOString(), sessions: ["860", "861"], owner: "user-002", organization: "1" },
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
  "850": [
    { registrationId: "31", studentNumber: "00127001", studentName: "Verified student" },
    { registrationId: "32", studentNumber: "00127002", studentName: "Registered student" },
  ],
  "860": [
    { registrationId: "61", studentNumber: "23127061", studentName: "Student One" },
    { registrationId: independentRegistrationId, studentNumber: "23127062", studentName: "Student Two" },
  ],
  "861": [{ registrationId: "63", studentNumber: "23127063", studentName: "Student Three" }],
  "820": Array.from({ length: 12 }, (_, index) => ({
    registrationId: String(index + 20), studentNumber: String(23127020 + index), studentName: "Workshop student " + (index + 1),
  })),
};
const lists = new Map<string, List>();
const drafts = new Map<string, Draft>();
const deletions = new Map<string, Receipt>();
const history = new Map<string, HistoryEvent[]>();
const versionFixtures = new Map<string, { versions: Version[]; revisions: number[] }>();
const versionResults = new Map<string, VersionResult>();
const versionReplays = new Map<string, VersionResult>();
const scoringPublications = new Map<string, { input: ScoringPublication; publishedAt: string }>();
let nextAuditId = 0;
const previouslyVerified = (activityId: string) => officialVersions(activityId).length > 0;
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
  lists.clear(); drafts.clear(); deletions.clear(); history.clear(); nextAuditId = 0;
  versionFixtures.clear();
  versionResults.clear(); versionReplays.clear();
  scoringPublications.clear();
}

export function setAttendanceVersionMock(activityId: string, versions: Version[]) {
  const revisions = fixtures.find(fixture => fixture.id === activityId)?.sessions.map(id => current(id).revision) ?? [];
  versionFixtures.set(activityId, { revisions, versions: structuredClone(versions).sort((a, b) => b.summary.version - a.summary.version) });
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
  const latestVersion = officialVersions(fixture.id)[0]?.summary.version ?? null;
  const revisions = versionFixtures.get(fixture.id)?.revisions;
  const complete = savedSessions === fixture.sessions.length;
  const matchesVersion = complete && fixture.sessions.every((id, index) => current(id).revision === revisions?.[index]);
  return {
    activityId: fixture.id, title: fixture.title, categoryId: "1", organizationName: "Student Activities",
    completedAt: fixture.completion, initialDeadlineAt,
    initialOverdue: !latestVersion && !!initialDeadlineAt && Date.parse(initialDeadlineAt) < Date.now(),
    resultState: latestVersion ? (matchesVersion ? "verified" : "pending_reconfirmation") :
      (complete ? "pending_verification" : "incomplete_attendance"),
    progress: { savedSessions, totalSessions: fixture.sessions.length }, latestVersion,
  };
}

function card(id: string, index: number): Schema["UC21SessionCard"] {
  const list = current(id);
  return { sessionId: id, startsAt: new Date(date - (9 - index) * day).toISOString(),
    endsAt: new Date(date - (9 - index) * day + 3_600_000).toISOString(), location: "Hall A",
    registeredCount: id === "830" ? null : roster(id).length, attendedCount: list.saved ? list.ids.length : null,
    listState: state(list), registrationEvidenceAvailable: id !== "830" };
}

const demoActivity = fixtures.find(fixture => fixture.id === "UC21-B3-VERIFIED")!;
const demoCompletion = demoActivity.completion!;
const demoSession = card(demoActivity.sessions[0], 0);
const demoVersions: Version[] = [2, 1].map(version => {
  const student = roster(demoSession.sessionId)[version - 1];
  return {
    activityId: demoActivity.id, title: demoActivity.title, completedAt: demoCompletion,
    initialDeadlineAt: new Date(Date.parse(demoCompletion) + 5 * day).toISOString(), scoringSemesterId: "1", minimumAttendedSessions: 1,
    summary: { version, initialLate: version === 1 ? false : null, confirmedAt: new Date(Date.parse(demoCompletion) + version * 3_600_000).toISOString(),
      confirmedByUserId: demoActivity.owner, confirmedByName: "Mock Manager", participantCount: 1 },
    sessions: [ { sessionId: demoSession.sessionId, startsAt: demoSession.startsAt, endsAt: demoSession.endsAt,
      location: demoSession.location, registeredCount: roster(demoSession.sessionId).length, attendedCount: 1 } ],
    items: [ { student, attendedCount: 1, attendedSessionIds: [demoSession.sessionId] } ],
  };
});

export function mockAdditionalAwardScope(ctx:AuthContext, activityId:string) {
  const activity=scoped(ctx).find(item=>item.id===activityId && item.owner===ctx.user.id);
  if (!activity) return { status:404,code:"NOT_FOUND" } as const;
  const latest=officialVersions(activityId)[0];
  if (!latest) return { status:409,code:"INVALID_STATE" } as const;
  return { semesterId:latest.scoringSemesterId,version:latest } as const;
}

function officialVersions(activityId: string): Version[] {
  return versionFixtures.get(activityId)?.versions ?? (activityId === demoActivity.id ? demoVersions : []);
}

function proposal(fixture: Fixture) {
  const activity = summary(fixture);
  const rosterAvailable = !fixture.sessions.includes("830");
  const complete = activity.progress.savedSessions === activity.progress.totalSessions;
  const hasProposal = complete && rosterAvailable;
  const writerAvailable = fixture.id === officialConfirmationMockActivityId;
  const scoring = scoringPublications.get(fixture.id)?.input;
  const students = new Map(fixture.sessions.flatMap(roster).map(student => [student.registrationId, student]));
  const confirmed = new Map(officialVersions(fixture.id)[0]?.items.map(row => [row.student.studentNumber, row]));
  const participants: Version["items"] = [];
  const items: Schema["UC21ProposalRow"][] = [];
  if (hasProposal) {
    for (const student of students.values()) {
      const attendedSessionIds = fixture.sessions.filter(id => current(id).ids.includes(student.registrationId));
      const previous = confirmed.get(student.studentNumber);
      confirmed.delete(student.studentNumber);
      if (attendedSessionIds.length) participants.push({ student, attendedSessionIds, attendedCount: attendedSessionIds.length });
      items.push({ student, proposedAttendedCount: attendedSessionIds.length, confirmedAttendedCount: previous?.attendedCount ?? null,
        difference: attendedSessionIds.length ? (previous ? "unchanged" : "added") : (previous ? "removed" : "unchanged") });
    }
    for (const row of confirmed.values()) items.push({ student: row.student, proposedAttendedCount: null,
      confirmedAttendedCount: row.attendedCount, difference: "removed" });
  }
  const blockers: Schema["UC21Proposal"]["blockers"] = [
    ...(!complete ? ["INCOMPLETE_ATTENDANCE"] as const : []),
    ...(!rosterAvailable ? ["REGISTRATION_EVIDENCE_UNAVAILABLE"] as const : []),
    ...(!activity.completedAt ? ["COMPLETION_UNAVAILABLE"] as const : []),
    ...(!writerAvailable && !scoring ? ["SCORING_CONFIGURATION_REQUIRED"] as const : []),
    ...(!writerAvailable ? ["AWARD_INTEGRATION_UNAVAILABLE"] as const : []),
  ];
  const revision = encodeURIComponent(JSON.stringify([fixture.id, fixture.completion, activity.latestVersion,
    fixture.sessions.map((id, i) => [card(id, i), current(id), roster(id)]), ...(scoring ? [scoring.publicationRef] : [])]));
  const data = { activity, hasProposal, canConfirm: hasProposal && blockers.length === 0, blockers,
    ...(scoring && { scoringMode: scoring.mode, ruleBoundScoring:true,
      ...(scoring.mode === "required_numeric_base" && { officialBaseConfirmation:true }) }),
    participantCount: hasProposal ? participants.length : null,
    addedCount: hasProposal ? items.filter(row => row.difference === "added").length : null,
    removedCount: hasProposal ? items.filter(row => row.difference === "removed").length : null,
    unchangedCount: hasProposal ? items.filter(row => row.difference === "unchanged" && row.confirmedAttendedCount !== null).length : null,
  };
  return { data, items, participants, etag: `"${revision}"` };
}

function publishVersion(ctx: AuthContext, fixture: Fixture, review: ReturnType<typeof proposal>, replayKey: string) {
  const { activity, addedCount, removedCount, unchangedCount } = review.data;
  const latest = versionResults.get(fixture.id);
  if (latest && activity.resultState === "verified") {
    const unchanged = { ...latest, addedParticipants: 0, removedParticipants: 0, unchangedParticipants: latest.summary.participantCount,
      awardedCredits: 0, reactivatedCredits: 0, excludedDependentCredits: 0, retainedIndependentCredits: 0 };
    versionReplays.set(replayKey, unchanged);
    return unchanged;
  }

  const versions = officialVersions(fixture.id);
  const previousVersion = activity.latestVersion;
  const pastParticipants = new Set(versions.flatMap(version => version.items.map(row => row.student.registrationId)));
  const added = review.items.filter(row => row.difference === "added" && row.student.registrationId !== independentRegistrationId);
  const confirmedAt = new Date(Date.now()).toISOString();
  const version = (previousVersion ?? 0) + 1;
  const versionSummary = { version, confirmedAt, confirmedByUserId: ctx.user.id, confirmedByName: ctx.user.fullName,
    participantCount: review.participants.length, initialLate: previousVersion === null ? activity.initialOverdue : null };
  const legacyCredits = !scoringPublications.has(fixture.id);
  const creditCounts = {
    awardedCredits: legacyCredits ? added.filter(row => !pastParticipants.has(row.student.registrationId)).length : 0,
    reactivatedCredits: legacyCredits ? added.filter(row => pastParticipants.has(row.student.registrationId)).length : 0,
    excludedDependentCredits: review.items.filter(row => row.difference === "removed" && row.student.registrationId !== independentRegistrationId).length,
    retainedIndependentCredits: review.items.some(row => row.student.registrationId === independentRegistrationId &&
      (row.confirmedAttendedCount !== null || (row.proposedAttendedCount ?? 0) > 0)) ? 1 : 0,
  };
  const auditId = String(++nextAuditId);
  const result: VersionResult = { activityId: fixture.id, summary: versionSummary, previousVersion, auditId,
    addedParticipants: addedCount!, removedParticipants: removedCount!, unchangedParticipants: unchangedCount!, ...creditCounts };
  const snapshot: Version = { activityId: fixture.id, title: fixture.title, completedAt: activity.completedAt!,
    initialDeadlineAt: activity.initialDeadlineAt!, scoringSemesterId: "1", minimumAttendedSessions: 1, summary: versionSummary,
    sessions: fixture.sessions.map((id, i) => {
      const { sessionId, startsAt, endsAt, location, registeredCount, attendedCount } = card(id, i);
      return { sessionId, startsAt, endsAt, location, registeredCount: registeredCount!, attendedCount: attendedCount! };
    }),
    items: review.participants };
  versionFixtures.set(fixture.id, { revisions: fixture.sessions.map(id => current(id).revision), versions: [snapshot, ...versions] });
  const events = history.get(fixture.id) ?? [];
  events.unshift({ auditId, actorUserId: ctx.user.id, occurredAt: confirmedAt, reason: null,
    change: { version, previousVersion, ...creditCounts } });
  history.set(fixture.id, events);
  versionResults.set(fixture.id, result);
  versionReplays.set(replayKey, result);
  return result;
}

/** Fixture-only scheduling projection with an explicit clock. The mock creates no durable notifications. */
export function verificationNoticeMock(activityId: string, now: Date) {
  const fixture = fixtures.find(item => item.id === activityId);
  if (!fixture || officialVersions(activityId).length || !fixture.completion) return null;
  const deadline = Date.parse(fixture.completion) + 5 * day;
  const kind = now.getTime() > deadline ? "overdue" : now.getTime() >= deadline - day ? "reminder" : null;
  return kind ? { kind, recipient: fixture.owner } : null;
}

function validVersionPage(request: Request) {
  const search = new URL(request.url).searchParams;
  const allows = (parameter: string, max: number) => {
    const values = search.getAll(parameter);
    return values.length === 0 || (values.length === 1 && (values[0] === "" ||
      (/^[0-9]+$/.test(values[0]) && Number(values[0]) >= 1 && Number(values[0]) <= max)));
  };
  return allows("page", 1_000_000) && allows("limit", 100);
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
  const byNumber = new Map(students.map(student => [student.studentNumber, student]));
  const list = draft.before;
  const before = new Set(list.ids);
  const after = new Set(draft.operation === "replace" || draft.operation === "create" ? [] : list.ids);
  const seen = new Set<string>();
  const counts = { submitted: draft.inputs.length, duplicatesSkipped: 0, invalid: 0, alreadyPresent: 0, nonmatching: 0, excluded: 0,
    added: 0, removed: 0, finalCount: 0 };
  const rows: Schema["UC21InputRow"][] = draft.inputs.map((input, index) => {
    const rowId = String(index + 1);
    const student = input.registrationId ? byId.get(input.registrationId) : byNumber.get(input.studentNumber ?? "");
    const id = student?.registrationId;
    let disposition: Schema["UC21InputRow"]["disposition"] = "accepted";
    let reasonCode: string | null = null;
    if (input.excluded) { disposition = "excluded"; reasonCode = "EXCLUDED"; counts.excluded++; }
    else if (!id) {
      disposition = "invalid";
      reasonCode = !input.studentNumber && !input.registrationId ? "INVALID_IDENTIFIER" : "STUDENT_NOT_REGISTERED_FOR_SESSION";
      counts.invalid++;
    } else if (seen.has(id)) { disposition = "duplicate"; reasonCode = "DUPLICATE_ROW"; counts.duplicatesSkipped++; }
    else if (draft.operation === "add" && before.has(id)) {
      disposition = "already_present"; reasonCode = "ALREADY_PRESENT"; counts.alreadyPresent++;
    } else if (draft.operation === "remove" && !after.delete(id)) {
      disposition = "no_match"; reasonCode = "NOT_IN_LIST"; counts.nonmatching++;
    } else if (draft.operation && draft.operation !== "remove") after.add(id);
    if (id && !input.excluded) seen.add(id);
    return { kind: "input", rowId, rowNumber: index + (draft.source === "manual" ? 1 : 2),
      studentNumber: student?.studentNumber ?? input.studentNumber ?? null, disposition, reasonCode,
      ...(!input.excluded && student ? { student } : {}) };
  });
  const added = [...after].filter(id => !before.has(id));
  const removed = list.ids.filter(id => !after.has(id));
  const final = [...after].sort((a, b) => byId.get(a)!.studentNumber.localeCompare(byId.get(b)!.studentNumber));
  counts.added = added.length; counts.removed = removed.length; counts.finalCount = final.length;
  return { byId, counts, rows, added, removed, final, list,
    canSave: Boolean(draft.operation && operations(list).includes(draft.operation) && counts.invalid === 0 && (draft.source === "manual" || seen.size > 0)),
    requiresDestructiveAcknowledgement: draft.operation === "replace" || removed.length > 0,
    requiresReason: previouslyVerified(draft.activityId) && removed.length > 0 };
}

function recordChange(ctx: AuthContext, activityId: string, sessionId: string, operation: Receipt["operation"],
  before: List, after: List, addedRegistrationIds: string[], removedRegistrationIds: string[], reason?: string) {
  const auditId = String(++nextAuditId);
  const events = history.get(activityId) ?? [];
  events.unshift({ auditId, actorUserId: ctx.user.id, occurredAt: new Date().toISOString(), reason: reason?.trim() || null,
    change: { operation, sessionId, beforeState: state(before), afterState: state(after), beforeRevision: String(before.revision),
      afterRevision: String(after.revision), addedRegistrationIds, removedRegistrationIds } });
  history.set(activityId, events);
  return auditId;
}

function render(request: Request, draft: Draft, status = 200) {
  const e = evaluate(draft);
  const requested = new URL(request.url).searchParams.get("view");
  const view = requested === "added" || requested === "removed" || requested === "final" ? requested : "input";
  const rows: Schema["UC21Preview"]["items"] = view === "input" ? e.rows : e[view].flatMap(id => {
    const student = e.byId.get(id);
    return student ? [{ kind: view, student }] : [];
  });
  const stage = draft.result ? "applied" : draft.cancelled ? "cancelled" : Date.parse(draft.expiresAt) <= Date.now() ? "expired" : draft.operation ? "review" : "parsed";
  const data: Schema["UC21Preview"] = { previewId: draft.id, activityId: draft.activityId, sessionId: draft.sessionId,
    source: draft.source, state: stage, operation: draft.operation, applicableOperations: operations(e.list), expiresAt: draft.expiresAt,
    summary: e.counts, canSave: stage === "review" && e.canSave,
    requiresDestructiveAcknowledgement: e.requiresDestructiveAcknowledgement, requiresReason: e.requiresReason, view, ...mockPage(rows, request) };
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
const scoringPath = apiUrl("/manager/activities/:activityId/training-policy");
const workshopScoring = {
  state: "available", semesterId: "20261", semesterName: "Q3/2026", policyKey: "mock-workshop-policy",
  interpretationRevision: "mock-workshop-revision",
  rules: [{ ruleKey: "3.1.workshop", points: 5, en: { label: "Lab workshop" }, vi: { label: "Buổi thực hành" } }],
  suggestedRuleKeys: ["3.1.workshop"],
  tuples: [{ ruleKey: "3.1.workshop", criterionId: "3", policyVersionId: "30", name: "Activity participation", code: "ACTIVITY", version: 1 }],
} satisfies Schema["ActivityTrainingPolicyOptions"];

function scoringOptions(fixture: Fixture): Schema["ActivityTrainingPolicyOptions"] {
  const publication = scoringPublications.get(fixture.id);
  if (publication) {
    const { input, publishedAt } = publication;
    return { state: "bound", binding: { mode: input.mode, semesterId: input.semesterId, ruleKey: input.ruleKey ?? null,
      publicationRef: input.publicationRef, publishedAt } };
  }
  if (previouslyVerified(fixture.id)) return { state: "closed" };
  return fixture.id === "UC21-B2-WORKSHOP" ? workshopScoring : { state: "unavailable" };
}

const withScoringOrganizer = (resolve: (fixture: Fixture, request: Request) => Response | Promise<Response>) =>
  withAuth(({ params, request }, ctx) => {
    if (!permissionsOf(ctx.db, ctx.user).includes("activity.manage")) return error(403, "FORBIDDEN");
    const fixture = scoped(ctx).find(item => item.id === params.activityId);
    if (!fixture) return unknown();
    return fixture.owner === ctx.user.id ? resolve(fixture, request) : error(403, "FORBIDDEN");
  }, { requireRole: "manager" });

export const function7AttendanceListHandlers = [
  http.get(scoringPath, withScoringOrganizer(fixture => ok(scoringOptions(fixture), 200, headers))),
  http.post(scoringPath, withScoringOrganizer(async (fixture, request) => {
    const input = await request.json().catch(() => null) as ScoringPublication | null;
    if (!input || ![input.reason, input.publicationRef].every(value => typeof value === "string" && !!value.trim() && value.length <= 200)) {
      return error(422, "VALIDATION_FAILED");
    }
    const receipt = { activityId: fixture.id, publicationRef: input.publicationRef };
    if (JSON.stringify(scoringPublications.get(fixture.id)?.input) === JSON.stringify(input)) return ok(receipt, 200, headers);
    const options = scoringOptions(fixture);
    if (options.state !== "available" || input.semesterId !== options.semesterId ||
      input.policyKey !== options.policyKey || input.interpretationRevision !== options.interpretationRevision) return error(409, "INVALID_STATE");
    const valid = input.mode === "required_numeric_base"
      ? options.tuples.some(tuple => tuple.ruleKey === input.ruleKey && tuple.criterionId === input.criterionId &&
          tuple.policyVersionId === input.policyVersionId)
      : (input.mode === "participation_only" || input.mode === "outcome_deferred") &&
        input.ruleKey === undefined && input.criterionId === undefined && input.policyVersionId === undefined;
    if (!valid) return error(422, "VALIDATION_FAILED");
    scoringPublications.set(fixture.id, { input, publishedAt: new Date().toISOString() });
    return ok(receipt, 200, headers);
  })),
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
  http.get(apiUrl(activityPath + "/history"), withMockAttendance(({ params, request }, ctx) => {
    const id = String(params.activityId);
    if (!scoped(ctx).some(fixture => fixture.id === id)) return unknown();
    return ok(mockPage(history.get(id) ?? [], request), 200, headers);
  })),
  http.get(apiUrl(activityPath + "/proposal"), withMockAttendance(({ params, request }, ctx) => {
    const fixture = scoped(ctx).find(item => item.id === params.activityId);
    if (!fixture) return unknown();
    if (!validVersionPage(request)) return error(400, "VALIDATION_FAILED");
    const review = proposal(fixture);
    return ok({ ...review.data, ...mockPage(review.items, request) }, 200, { ...headers, ETag: review.etag });
  })),
  http.get(apiUrl(activityPath + "/versions"), withMockAttendance(({ params, request }, ctx) => {
    const fixture = scoped(ctx).find(item => item.id === params.activityId);
    if (!fixture) return unknown();
    if (!validVersionPage(request)) return error(400, "VALIDATION_FAILED");
    return ok(mockPage(officialVersions(fixture.id).map(row => row.summary), request), 200, headers);
  })),
  http.get(apiUrl(activityPath + "/versions/:version"), withMockAttendance(({ params, request }, ctx) => {
    const version = typeof params.version === "string" && /^[1-9][0-9]{0,9}$/.test(params.version) ? Number(params.version) : 0;
    if (!version || version > 2147483647 || !validVersionPage(request)) return error(400, "VALIDATION_FAILED");
    const fixture = scoped(ctx).find(item => item.id === params.activityId);
    const stored = fixture && officialVersions(fixture.id).find(row => row.summary.version === version);
    return stored ? ok({ ...stored, ...mockPage(stored.items, request) }, 200, headers) : unknown();
  })),
  http.get(apiUrl(activityPath + "/export"), withMockAttendance(({ params, request }, ctx) => {
    const search = new URL(request.url).searchParams;
    const language = search.get("language") ?? "vi";
    if ([...search.keys()].some(key => key !== "language") || search.getAll("language").length > 1 ||
        (language !== "vi" && language !== "en")) return error(400, "VALIDATION_FAILED");
    const fixture = scoped(ctx).find(item => item.id === params.activityId);
    if (!fixture) return unknown();
    const latest = officialVersions(fixture.id)[0];
    if (!latest) return error(409, "INVALID_STATE");
    return new Response(mockParticipationPdf(latest, language), { headers: { ...headers,
      "Content-Type": "application/pdf", "Content-Language": language, "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `attachment; filename="participation-list-${fixture.id}-v${latest.summary.version}.pdf"`,
    } });
  })),
  http.all(apiUrl(activityPath + "/export"), () => error(405, "METHOD_NOT_ALLOWED")),
  http.post(apiUrl(activityPath + "/versions"), withMockAttendance(async ({ params, request }, ctx) => {
    const fixture = scoped(ctx).find(item => item.id === params.activityId);
    if (!fixture) return unknown();
    if (fixture.id !== officialConfirmationMockActivityId) return error(405, "METHOD_NOT_ALLOWED");
    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return error(415, "UNSUPPORTED_MEDIA_TYPE");
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => key !== "confirmed")) {
      return error(400, "VALIDATION_FAILED");
    }
    if (body.confirmed !== true) return error(422, "VALIDATION_FAILED");
    const etag = request.headers.get("If-Match");
    if (!etag) return error(428, "PRECONDITION_REQUIRED");
    const replayKey = JSON.stringify([ctx.user.id, fixture.id, etag]);
    const replay = versionReplays.get(replayKey);
    if (replay) return ok(replay, 200, headers);
    const review = proposal(fixture);
    if (etag !== review.etag) return error(412, "PRECONDITION_FAILED");
    if (!review.data.canConfirm) return error(409, "ATTENDANCE_EVIDENCE_UNAVAILABLE");
    return ok(publishVersion(ctx, fixture, review, replayKey), 200, headers);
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
    const contentType = request.headers.get("Content-Type") ?? "";
    const list = current(id);
    const draft: Draft = { id: crypto.randomUUID(), owner: ctx.user.id, activityId, sessionId: id, version: 1, before: list,
      source: "manual", operation: null, inputs: [], expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() };
    if (contentType.startsWith("multipart/form-data")) {
      const file = await parseMockAttendanceFile(request);
      if ("status" in file) return error(file.status, file.code);
      draft.source = file.source;
      draft.inputs = file.studentNumbers.map(studentNumber => ({ studentNumber }));
    } else if (contentType.startsWith("application/json")) {
      const payload = await request.json().catch(() => null) as Schema["UC21ManualDraft"] | null;
      if (!payload || !isOperation(payload.operation) || !Array.isArray(payload.registrationIds)
        || payload.registrationIds.some(row => typeof row !== "string" || !/^[1-9][0-9]{0,18}$/.test(row))) return error(400, "VALIDATION_FAILED");
      if (payload.registrationIds.length > 5000) return error(422, "VALIDATION_FAILED");
      if (!operations(list).includes(payload.operation)) return error(409, "INVALID_STATE");
      draft.operation = payload.operation;
      draft.inputs = payload.registrationIds.map(registrationId => ({ registrationId }));
    } else return error(415, "UNSUPPORTED_MEDIA_TYPE");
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
    if (draft.before.revision !== list.revision) return error(409, "STALE_PREVIEW");
    const payload = await request.json().catch(() => null) as Schema["UC21PreviewUpdate"] | null;
    if (!payload) return error(400, "VALIDATION_FAILED");
    if (payload.operation !== undefined && !isOperation(payload.operation)) return error(400, "VALIDATION_FAILED");
    if (payload.operation && !operations(list).includes(payload.operation)) return error(409, "INVALID_STATE");
    const excluded = payload.excludeRowIds ?? [];
    const repairs = payload.repairs ?? [];
    if (!Array.isArray(repairs) || !Array.isArray(excluded) || (!payload.operation && !repairs.length && !excluded.length) ||
        repairs.some(edit => !edit || typeof edit.studentNumber !== "string" || !edit.studentNumber.trim() || edit.studentNumber.length > 128)) {
      return error(400, "VALIDATION_FAILED");
    }
    const rowIds = [...excluded, ...repairs.map(row => row.rowId)];
    if (new Set(rowIds).size !== rowIds.length || rowIds.some(id => typeof id !== "string" || !/^[1-9][0-9]*$/.test(id))) {
      return error(400, "VALIDATION_FAILED");
    }
    if (rowIds.some(id => !draft.inputs[Number(id) - 1])) return error(422, "VALIDATION_FAILED");
    for (const repair of repairs) draft.inputs[Number(repair.rowId) - 1] = { studentNumber: repair.studentNumber.trim() };
    for (const id of excluded) draft.inputs[Number(id) - 1].excluded = true;
    if (payload.operation) draft.operation = payload.operation;
    draft.version++;
    return render(request, draft);
  })),
  http.delete(apiUrl(draftPath), withMockAttendance(({ params, request }, ctx) => {
    const draft = getDraft(ctx, String(params.draftId));
    if (!draft) return unknown();
    const reject = match(request, draftEtag(draft));
    if (reject) return reject;
    if (draft.cancelled || draft.result) return error(409, "INVALID_STATE");
    if (Date.parse(draft.expiresAt) <= Date.now()) return error(409, "IMPORT_EXPIRED");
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
    if (draft.before.revision !== current(draft.sessionId).revision) return error(409, "STALE_PREVIEW");
    if (!draft.operation || !e.canSave || (e.requiresReason && !payload.reason?.trim()) ||
        (e.requiresDestructiveAcknowledgement && !payload.acknowledgeDestructive)) return error(422, "VALIDATION_FAILED");
    const unchanged = e.list.saved && !e.added.length && !e.removed.length;
    const saved = { revision: e.list.revision + Number(!unchanged), saved: true, ids: e.final };
    lists.set(draft.sessionId, saved);
    const receipt: Receipt = { activityId: draft.activityId, sessionId: draft.sessionId, operation: draft.operation, unchanged,
      listState: state(saved), listRevision: String(saved.revision), added: e.added.length, removed: e.removed.length,
      finalCount: saved.ids.length, auditId: unchanged ? null :
        recordChange(ctx, draft.activityId, draft.sessionId, draft.operation, e.list, saved, e.added, e.removed, payload.reason) };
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
    if (previouslyVerified(activityId) && !payload.reason?.trim()) return error(422, "VALIDATION_FAILED");
    const next = { revision: list.revision + 1, saved: false, ids: [] };
    lists.set(id, next);
    const receipt: Receipt = { activityId, sessionId: id, operation: "delete", unchanged: false, listState: "missing",
      listRevision: String(next.revision), added: 0, removed: list.ids.length, finalCount: null,
      auditId: recordChange(ctx, activityId, id, "delete", list, next, [], list.ids, payload.reason) };
    deletions.set(key, receipt);
    return ok(receipt, 200, headers);
  })),
];
