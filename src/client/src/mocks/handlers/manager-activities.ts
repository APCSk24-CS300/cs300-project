import { mockProgramName, mockRoom } from "@/mocks/db/reference-data";
import { mockScoringTerm } from "@/mocks/handlers/reference-data";
import { vnDay } from "@/mocks/utils/reference-calendar";
import { http, HttpResponse } from "msw";
import { recordChange } from "@/mocks/db/activity-history";
import { MOCK_ORGANIZATIONS, MOCK_SEMESTERS, semesterName } from "@/mocks/db/lookups";
import { attachmentLists, ensureManager, inlineImageIdsOf, isActiveMember, ORGANIZATION_PARENT, scopeOf, scopeSummary, type MockActivity, type MockManager, type MockSession, type ScopeRow } from "@/mocks/db/manager-activities";
import { readDb, writeDb } from "@/mocks/db/store";
import type { MockDb } from "@/mocks/db/types";
import { isMockFollowed } from "@/mocks/handlers/activity-discovery";
import { withAuth, withFailureSwitch, type AuthContext } from "@/mocks/handlers/guards";
import {
  allowedTransitions, canTransition, computeCancellationDeadline, DRAFT_FIELDS, publishReadiness, validateDraft, type Draft, type FieldError,
} from "@/mocks/utils/activity-rules";
import { fail, ok } from "@/mocks/utils/envelope";
import type { RichDoc } from "@/libs/rich-document";
import { readRichField } from "@/mocks/utils/rich-text";
import { MOCK_TRAINING_SECTIONS, mockSectionTitle } from "@/mocks/db/training-sections";
import { textToDoc } from "@/mocks/utils/rich-document";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import type { OperationName } from "@/mocks/db/types";

/**
 * Activity Management for managers (specs/007-activity-management, UC-18) and the student's read of one activity. The same rules,
 * status codes and error codes as the server: scope first (404 outside the manager's organizations, 403 for a member who is not
 * linked), then validation, then state; `If-Match` is required on writes; notices are counted after the change is made.
 */

const SEMESTERS = MOCK_SEMESTERS.map((s) => ({ id: s.id, startsAt: s.startDate }));
const CATEGORY_IDS = ["1", "2"];
const PATCH_FIELDS = DRAFT_FIELDS.filter((f) => f !== "organizationId");

const guarded = (op: OperationName, resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch(op, withAuth(resolver, { requireRole: "manager" }));
const forbidden = () => fail(403, "FORBIDDEN", "You do not have permission to perform this operation.");
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nowIso = () => new Date().toISOString();

function problem(status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) {
  return new Response(JSON.stringify({ success: false, code, message, ...extra }), { status, headers: { "Content-Type": "application/json", ...headers } });
}

/** The organizations in the manager's scope (D-055). */
const memberOrgs = (m: MockManager, userId: string) => scopeOf(m, userId).organizationIds;
const isOffice = (m: MockManager, userId: string) => scopeOf(m, userId).office;
const confirmedOf = (m: MockManager, activityId: string) => m.registrations.filter((r) => r.activityId === activityId && r.status === "confirmed").length;
const orgName = (id: string) => MOCK_ORGANIZATIONS.find((o) => o.id === id)?.name ?? `Organization ${id}`;

/** Category names of the manager mock (the same list as `GET /manager/categories`). */
const CATEGORY_NAMES: Record<string, string> = { "1": "Volunteering", "2": "Research" };

/**
 * `GET /activities/{id}` for an activity made in Activity Management: the same detail shape as the registration mock and the server
 * (registration detail plus rich content and discovery metadata), so the student page reads every activity alike. The older fields
 * (`activityId`, `status`, `organizationName`, announcement `message`) stay for the readers written before.
 */
function studentDetailView(m: MockManager, a: MockActivity, user: AuthContext["user"], db: MockDb) {
  const now = Date.now();
  const sessions = [...a.sessions].sort((x, y) => x.startsAt.localeCompare(y.startsAt));
  const registrations = m.registrations.filter((r) => r.activityId === a.activityId);
  const confirmed = registrations.filter((r) => r.status === "confirmed").length;
  const opens = a.registrationOpensAt ?? a.createdAt;
  const closes = a.registrationClosesAt ?? opens;
  const free = a.capacity === null ? null : Math.max(0, a.capacity - confirmed);
  const published = a.status === "published";
  const state = published && now < Date.parse(opens) ? "upcoming" : !(published && Date.parse(opens) <= now && now < Date.parse(closes)) ? "closed" : free === 0 ? "full" : "open";
  const isStudent = user.role === "student";
  const mine = isStudent ? registrations.find((r) => r.userId === user.id && ["confirmed", "waitlisted", "pending_approval"].includes(r.status)) : undefined;
  const semester = (id: string | null) => {
    const s = MOCK_SEMESTERS.find((x) => x.id === id);
    return s ? { id: Number(s.id), name: semesterName(s.code), startsAt: `${s.startDate}T00:00:00+07:00`, endsAt: `${s.endDate}T23:59:59+07:00` } : null;
  };
  const semesters = [semester(a.semesterId), semester(a.secondSemesterId)].filter((s): s is NonNullable<typeof s> => s !== null);
  const scoring = semester(a.scoringSemesterId);
  const waitlistEnabled = a.waitlistEnabled && sessions.length === 1;
  const announcements = m.announcements.filter((x) => x.activityId === a.activityId).sort((x, y) => y.publishedAt.localeCompare(x.publishedAt));
  return {
    id: a.activityId,
    title: a.title,
    category: CATEGORY_NAMES[a.categoryId ?? ""] ?? "",
    organization: orgName(a.organizationId),
    startsAt: sessions[0]?.startsAt ?? null,
    endsAt: sessions.reduce<string | null>((max, s) => (!max || s.endsAt > max ? s.endsAt : max), null),
    location: sessions[0]?.location ?? null,
    sessionCount: sessions.length,
    capacity: a.capacity,
    confirmedCount: confirmed,
    availableSeats: free,
    waitlistEnabled,
    waitlistCount: registrations.filter((r) => r.status === "waitlisted").length,
    registrationOpensAt: opens,
    registrationClosesAt: closes,
    registrationState: state,
    myRegistration: mine ? { id: mine.id, status: mine.status, queuePosition: null } : null,
    description: a.description,
    descriptionDoc: a.descriptionDoc ?? (a.description ? textToDoc(a.description) : null),
    eligibilityNotes: null,
    eligibleFaculties: a.eligibility.facultyIds.map((id) => ({ id, name: db.faculties.find((f) => f.id === id)?.name ?? id })),
    // `studentVisible` already hides the activity from an ineligible student; other viewers are "unknown".
    eligible: isStudent ? true : null,
    sessions: sessions.map((s) => ({ id: s.sessionId, startsAt: s.startsAt, endsAt: s.endsAt, location: s.location, capacity: s.capacity, confirmedCount: sessions.length === 1 ? confirmed : 0, accessMode: s.accessMode, accessLink: s.accessLink, roomId: s.roomId ?? null, room: mockRoom(s.roomId)?.room ?? null })),
    minSessionsRequired: a.minAttendedSessions,
    minAttendedSessions: a.minAttendedSessions,
    cancellationDeadline: a.cancellationDeadline,
    waitlistAvailable: state === "full" && waitlistEnabled && isStudent && !mine,
    activityStatus: a.status,
    semester: semesters[0],
    semesters,
    scoringSemester: scoring ? { id: scoring.id, name: scoring.name } : null,
    eligiblePrograms: (a.eligibility.programIds ?? []).map((id) => ({ id, name: mockProgramName(id) })),
    ...(isStudent && sessions[0] ? mockScoringTerm(vnDay(new Date(sessions[0].startsAt)), user.facultyId, "vi") : { scoringTerm: null, scoringTermReason: null }),
    topic: a.topic,
    eligibleEnrollmentYears: a.eligibility.enrollmentYears,
    score: null,
    isFollowed: isStudent ? isMockFollowed(user.id, a.activityId) : null,
    files: attachmentLists(m, a.activityId).files,
    announcements: announcements.map((x) => ({
      id: x.announcementId, title: x.title, body: x.message, publishedAt: x.publishedAt,
      announcementId: x.announcementId, activityId: x.activityId, message: x.message, bodyDoc: x.bodyDoc ?? textToDoc(x.message), authorName: null,
    })),
    activityId: a.activityId,
    status: a.status,
    organizationName: orgName(a.organizationId),
  };
}

/** The contract `ManagerActivity` for one viewer. */
export function activityView(m: MockManager, a: MockActivity, viewerId: string) {
  const rest: Partial<MockActivity> = structuredClone(a);
  delete rest.wasPublished;
  return {
    ...rest,
    // as the server: each session carries its structured room (SessionRoom), also when the room was deactivated later
    sessions: a.sessions.map((s) => ({ ...structuredClone(s), roomId: s.roomId ?? null, room: mockRoom(s.roomId)?.room ?? null })),
    descriptionDoc: a.descriptionDoc ?? (a.description ? textToDoc(a.description) : null),
    ...attachmentLists(m, a.activityId),
    confirmedCount: confirmedOf(m, a.activityId),
    canManage: m.links.includes(`${viewerId}|${a.activityId}`) || isOffice(m, viewerId),
    allowedTransitions: allowedTransitions(a.status),
    trainingSection: a.trainingSection ? { ...a.trainingSection, title: mockSectionTitle(a.trainingSection.sectionKey) } : null,
  };
}

type SectionIn = { policyKey: string; sectionKey: string; reason: string };

/** As the server's sectionColumns (spec 010 D-006): null clears, the same pair keeps its classification, a new pair is `proposed`. */
function nextSection(input: unknown, before: MockActivity["trainingSection"]): MockActivity["trainingSection"] {
  if (input === undefined) return before ?? null;
  if (input === null) return null;
  const v = input as SectionIn;
  const same = before && before.policyKey === v.policyKey && before.sectionKey === v.sectionKey;
  return { policyKey: v.policyKey, sectionKey: v.sectionKey, classification: same ? before!.classification : "proposed", reason: v.reason.trim() };
}

function etagged(a: MockActivity, body: unknown, status = 200) {
  return ok(body, status, { ETag: `"${a.version}"` });
}

/** The fields of an activity that the history compares, as the server stores them. */
const comparable = (a: MockActivity): Record<string, unknown> => ({
  title: a.title, description: a.description, categoryId: a.categoryId, topic: a.topic, semesterId: a.semesterId, secondSemesterId: a.secondSemesterId,
  scoringSemesterId: a.scoringSemesterId, registrationOpensAt: a.registrationOpensAt, registrationClosesAt: a.registrationClosesAt,
  waitlistEnabled: a.waitlistEnabled, capacity: a.capacity, minAttendedSessions: a.minAttendedSessions, eligibility: a.eligibility,
  sessions: a.sessions.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, accessMode: s.accessMode, location: s.location, accessLink: s.accessLink, capacity: s.capacity })),
  trainingSection: a.trainingSection ? { policyKey: a.trainingSection.policyKey, sectionKey: a.trainingSection.sectionKey, classification: a.trainingSection.classification, reason: a.trainingSection.reason } : null,
});

function changed(before: Record<string, unknown>, after: Record<string, unknown>) {
  const keys = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
  return { before: Object.fromEntries(keys.map((k) => [k, before[k] ?? null])), after: Object.fromEntries(keys.map((k) => [k, after[k] ?? null])), count: keys.length };
}

/** `If-Match` as a version: number, `null` when absent, `undefined` when it is not a version. */
function ifMatch(request: Request): number | null | undefined {
  const raw = request.headers.get("If-Match");
  if (raw === null) return null;
  const m = /^(?:W\/)?"(\d+)"$/.exec(raw.trim());
  return m ? Number(m[1]) : undefined;
}

function requireVersion(request: Request): number | Response {
  const v = ifMatch(request);
  if (v === undefined) return fail(400, "VALIDATION_FAILED", "If-Match must be the ETag of the version you reviewed", [{ field: "If-Match", code: "INVALID_FORMAT", message: "Use the quoted version from the ETag header" }]);
  if (v === null) return problem(428, "PRECONDITION_REQUIRED", "Send the version you reviewed in the If-Match header");
  return v;
}

type Scope = { kind: "ok"; activity: MockActivity } | { kind: "res"; response: Response };

/** Loads the activity and applies the scope rules; refusals are written to the audit list of the mock. */
function scoped(db: MockDb, activityId: string, userId: string, write: boolean): Scope {
  const m = ensureManager(db);
  const activity = m.activities.find((a) => a.activityId === activityId);
  if (!activity) return { kind: "res", response: fail(404, "NOT_FOUND", "This activity does not exist") };
  if (!memberOrgs(m, userId).includes(activity.organizationId)) return { kind: "res", response: fail(404, "NOT_FOUND", "This activity does not exist") };
  if (write && !m.links.includes(`${userId}|${activityId}`) && !isOffice(m, userId)) return { kind: "res", response: forbidden() };
  return { kind: "ok", activity };
}

function sessionsFrom(input: unknown, old: MockSession[], seq: () => string): MockSession[] {
  return (Array.isArray(input) ? input : []).map((s) => {
    const row = s as Record<string, unknown>;
    const keep = typeof row.sessionId === "string" && old.some((o) => o.sessionId === row.sessionId) ? (row.sessionId as string) : seq();
    const place = typeof row.roomId === "string" ? mockRoom(row.roomId) : null;
    return {
      sessionId: keep, startsAt: new Date(String(row.startsAt)).toISOString(), endsAt: new Date(String(row.endsAt)).toISOString(), accessMode: row.accessMode as MockSession["accessMode"],
      roomId: place ? String(row.roomId) : null,
      location: place ? place.label : typeof row.location === "string" && row.location.trim() ? row.location.trim() : null, accessLink: typeof row.accessLink === "string" && row.accessLink.trim() ? row.accessLink.trim() : null,
      capacity: typeof row.capacity === "number" ? row.capacity : null,
    };
  });
}

function unknownRefs(draft: Draft): FieldError[] {
  const out: FieldError[] = [];
  if (draft.categoryId && !CATEGORY_IDS.includes(draft.categoryId)) out.push({ field: "categoryId", code: "INVALID_VALUE", message: "This category does not exist" });
  for (const f of ["semesterId", "secondSemesterId", "scoringSemesterId"] as const) {
    const v = draft[f];
    if (v && !SEMESTERS.some((s) => s.id === v)) out.push({ field: f, code: "INVALID_VALUE", message: "This semester does not exist" });
  }
  ((draft.sessions as { roomId?: unknown }[] | undefined) ?? []).forEach((s, i) => {
    if (typeof s?.roomId === "string" && !mockRoom(s.roomId)) out.push({ field: `sessions[${i}].roomId`, code: "INVALID_VALUE", message: "This room does not exist or is inactive" });
  });
  const section = draft.trainingSection as SectionIn | null | undefined;
  if (section && typeof section.sectionKey === "string" && !MOCK_TRAINING_SECTIONS.some((s) => s.sectionKey === section.sectionKey)) {
    out.push({ field: "trainingSection.sectionKey", code: "INVALID_VALUE", message: "This training policy section does not exist" });
  }
  return out;
}

function toDraft(a: MockActivity): Draft {
  return {
    title: a.title, description: a.description, descriptionDoc: a.descriptionDoc, organizationId: a.organizationId, categoryId: a.categoryId, topic: a.topic, semesterId: a.semesterId,
    secondSemesterId: a.secondSemesterId, scoringSemesterId: a.scoringSemesterId, eligibility: a.eligibility, registrationOpensAt: a.registrationOpensAt,
    registrationClosesAt: a.registrationClosesAt, waitlistEnabled: a.waitlistEnabled, capacity: a.capacity, minAttendedSessions: a.minAttendedSessions,
    sessions: a.sessions.map((s) => ({ ...s, roomId: s.roomId ?? null, room: mockRoom(s.roomId)?.room ?? null })),
    trainingSection: a.trainingSection ? { policyKey: a.trainingSection.policyKey, sectionKey: a.trainingSection.sectionKey, reason: a.trainingSection.reason } : null,
  };
}

/** One notification per distinct confirmed or waitlisted registrant and follower (or the given people). Returns how many. */
function notify(m: MockManager, activityId: string, type: string, message: string, only?: string[]): { status: "queued"; recipientCount: number } {
  const people = only ?? [...new Set([
    ...m.registrations.filter((r) => r.activityId === activityId && (r.status === "confirmed" || r.status === "waitlisted")).map((r) => r.userId),
    ...m.follows.filter((f) => f.activityId === activityId).map((f) => f.userId),
  ])];
  for (const userId of people) m.notices.push({ userId, activityId, announcementId: null, type, message });
  return { status: "queued", recipientCount: people.length };
}

export const managerActivityHandlers = [
  http.get(apiUrl("/manager/activities"), guarded("listManagerActivities", async ({ request }, { user, db }: AuthContext) => {
    await delay();
    const m = ensureManager(db);
    const q = new URL(request.url).searchParams;
    const errors: FieldError[] = [];
    const num = (name: string, fallback: number, max: number) => {
      const raw = q.get(name);
      if (raw === null || raw === "") return fallback;
      const n = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
      if (!Number.isInteger(n) || n < 1 || n > max) { errors.push({ field: name, code: "INVALID_VALUE", message: `Use a whole number from 1 to ${max}` }); return fallback; }
      return n;
    };
    const page = num("page", 1, 1_000_000);
    const limit = num("limit", 10, 100);
    const status = q.get("status") ?? "";
    if (status && !["draft", "published", "ongoing", "completed", "cancelled"].includes(status)) errors.push({ field: "status", code: "INVALID_VALUE", message: "Use a valid status" });
    for (const field of ["manageable", "createdByMe"]) {
      const v = q.get(field);
      if (v !== null && v !== "true" && v !== "false") errors.push({ field, code: "INVALID_VALUE", message: "Use true or false" });
    }
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const orgs = memberOrgs(m, user.id);
    const canManage = (id: string) => m.links.includes(`${user.id}|${id}`) || isOffice(m, user.id);
    const manageable = q.get("manageable") === "true";
    const mine = q.get("createdByMe") === "true";
    const org = q.get("organizationId") ?? "";
    const search = (q.get("q") ?? "").trim().toLowerCase();
    const rows = m.activities.filter((a) => orgs.includes(a.organizationId) && (!status || a.status === status) && (!org || a.organizationId === org) && (!search || a.title.toLowerCase().includes(search))
      && (!manageable || canManage(a.activityId)) && (!mine || a.createdBy === user.id));
    const items = rows.slice((page - 1) * limit, page * limit).map((a) => ({
      activityId: a.activityId, title: a.title, status: a.status, organizationId: a.organizationId, organizationName: orgName(a.organizationId), startsAt: a.sessions[0]?.startsAt ?? null,
      registrationOpensAt: a.registrationOpensAt, registrationClosesAt: a.registrationClosesAt, capacity: a.capacity, confirmedCount: confirmedOf(m, a.activityId),
      canManage: canManage(a.activityId), version: a.version,
    }));
    return ok({ items, pagination: { page, limit, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) } });
  })),

  http.post(apiUrl("/manager/activities"), guarded("saveManagerActivity", async ({ request }, { user, db }: AuthContext) => {
    await delay();
    const m = ensureManager(db);
    const body = (await request.json().catch(() => ({}))) as unknown;
    const input = isRecord(body) ? body : {};
    const orgId = typeof input.organizationId === "string" ? input.organizationId : "";
    if (orgId && !memberOrgs(m, user.id).includes(orgId)) return forbidden();
    const draft = { ...input } as Draft;
    // a new activity has no attachments yet, so a description cannot carry an image (D-048)
    const richErrors = readRichField(draft, "description", "descriptionDoc", { imageIds: new Set() }, true);
    const errors = [...richErrors, ...validateDraft(draft, SEMESTERS), ...unknownRefs(draft)];
    if (!orgId) errors.push({ field: "organizationId", code: "REQUIRED", message: "Choose the organization" });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    if (!draft.scoringSemesterId && draft.semesterId && !draft.secondSemesterId) draft.scoringSemesterId = draft.semesterId;
    m.seq += 1;
    const id = `ACT-NEW-${m.seq}`;
    const elig = isRecord(draft.eligibility) ? (draft.eligibility as { enrollmentYears?: number[]; facultyIds?: string[] }) : {};
    let sessionSeq = 0;
    const a: MockActivity = {
      activityId: id, title: draft.title!.trim(), description: typeof draft.description === "string" && draft.description.trim() ? draft.description.trim() : null,
      descriptionDoc: (draft.descriptionDoc as RichDoc | null | undefined) ?? null, status: "draft",
      organizationId: orgId, categoryId: draft.categoryId ?? null, topic: (draft.topic as MockActivity["topic"]) ?? "neither", semesterId: draft.semesterId ?? null,
      secondSemesterId: draft.secondSemesterId ?? null, scoringSemesterId: draft.scoringSemesterId ?? null,
      eligibility: { enrollmentYears: [...(elig.enrollmentYears ?? [])], facultyIds: [...(elig.facultyIds ?? [])], programIds: [...((elig as { programIds?: string[] }).programIds ?? [])] },
      registrationOpensAt: draft.registrationOpensAt ? new Date(draft.registrationOpensAt).toISOString() : null,
      registrationClosesAt: draft.registrationClosesAt ? new Date(draft.registrationClosesAt).toISOString() : null,
      createdBy: user.id, cancellationDeadline: null, waitlistEnabled: draft.waitlistEnabled === true, capacity: draft.capacity ?? null, minAttendedSessions: draft.minAttendedSessions ?? null,
      sessions: sessionsFrom(draft.sessions, [], () => `s-${id}-${++sessionSeq}`), version: 1, createdAt: nowIso(), updatedAt: nowIso(), wasPublished: false,
      trainingSection: nextSection(draft.trainingSection, null),
    };
    a.cancellationDeadline = computeCancellationDeadline(a.sessions);
    m.activities.push(a);
    m.links.push(`${user.id}|${id}`);
    recordChange(db, { actorId: user.id, activityId: id, action: "activity.create", reason: "Draft created", after: comparable(a) });
    writeDb(db);
    return etagged(a, activityView(m, a, user.id), 201);
  })),

  http.get(apiUrl("/manager/activities/:activityId"), guarded("listManagerActivities", async ({ params }, { user, db }: AuthContext) => {
    await delay();
    const s = scoped(db, String(params.activityId), user.id, false);
    if (s.kind === "res") return s.response;
    return etagged(s.activity, activityView(ensureManager(db), s.activity, user.id));
  })),

  http.patch(apiUrl("/manager/activities/:activityId"), guarded("saveManagerActivity", async ({ request, params }, { user, db }: AuthContext) => {
    await delay();
    const id = String(params.activityId);
    const s = scoped(db, id, user.id, true);
    if (s.kind === "res") return s.response;
    const version = requireVersion(request);
    if (typeof version !== "number") return version;
    const m = ensureManager(db);
    const a = s.activity;
    const body = (await request.json().catch(() => ({}))) as unknown;
    const raw = isRecord(body) ? { ...body } : {};
    const confirm = raw.confirmCapacityReduction === true;
    delete raw.confirmCapacityReduction;
    const errors: FieldError[] = [...readRichField(raw, "description", "descriptionDoc", { imageIds: new Set(inlineImageIdsOf(m, id)) }, true)];
    for (const key of Object.keys(raw)) {
      if (key === "organizationId") errors.push({ field: key, code: "INVALID_VALUE", message: "The organization of an activity cannot be changed" });
      else if (!PATCH_FIELDS.includes(key)) errors.push({ field: key, code: "INVALID_VALUE", message: `${key} cannot be set` });
    }
    const known = Object.fromEntries(Object.entries(raw).filter(([k]) => PATCH_FIELDS.includes(k))) as Draft;
    const merged: Draft = { ...toDraft(a), ...known };
    errors.push(...(a.status === "draft" ? validateDraft(merged, SEMESTERS) : publishReadiness(merged, SEMESTERS)), ...unknownRefs(known));
    const seen = new Set<string>();
    const unique = errors.filter((e) => { const k = `${e.field}|${e.code}`; if (seen.has(k)) return false; seen.add(k); return true; });
    if (unique.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", unique);
    if (version !== a.version) return problem(412, "PRECONDITION_FAILED", "The activity was changed by someone else, review the latest values", { current: activityView(m, a, user.id) }, { ETag: `"${a.version}"` });
    if (a.status === "completed" || a.status === "cancelled") return fail(409, "ACTIVITY_CLOSED", `A ${a.status} activity can no longer be changed`);

    const confirmed = confirmedOf(m, id);
    const capacity = known.capacity === undefined ? a.capacity : known.capacity;
    const excess = capacity !== null && confirmed > capacity ? confirmed - capacity : 0;
    if (excess > 0 && !confirm) return problem(409, "CAPACITY_CONFIRMATION_REQUIRED", "This capacity is below the number of confirmed participants; confirm to move the excess", { confirmedCount: confirmed, excessCount: excess });

    const before = JSON.stringify(a.sessions.map((x) => [x.startsAt, x.endsAt, x.location, x.accessMode, x.accessLink]));
    const stored = structuredClone(comparable(a));
    let sessionSeq = a.sessions.length + 10;
    if (known.title !== undefined) a.title = known.title.trim();
    if (known.description !== undefined) a.description = known.description?.trim() || null;
    if (known.descriptionDoc !== undefined) a.descriptionDoc = known.descriptionDoc as RichDoc | null;
    if (known.categoryId !== undefined) a.categoryId = known.categoryId;
    if (known.topic !== undefined) a.topic = known.topic as MockActivity["topic"];
    if (known.semesterId !== undefined) a.semesterId = known.semesterId;
    if (known.secondSemesterId !== undefined) a.secondSemesterId = known.secondSemesterId;
    if (known.scoringSemesterId !== undefined) a.scoringSemesterId = known.scoringSemesterId;
    if (known.registrationOpensAt !== undefined) a.registrationOpensAt = known.registrationOpensAt ? new Date(known.registrationOpensAt).toISOString() : null;
    if (known.registrationClosesAt !== undefined) a.registrationClosesAt = known.registrationClosesAt ? new Date(known.registrationClosesAt).toISOString() : null;
    if (known.waitlistEnabled !== undefined) a.waitlistEnabled = known.waitlistEnabled;
    if (known.minAttendedSessions !== undefined) a.minAttendedSessions = known.minAttendedSessions;
    if (known.trainingSection !== undefined) a.trainingSection = nextSection(known.trainingSection, a.trainingSection);
    if (isRecord(known.eligibility)) {
      const e = known.eligibility as { enrollmentYears?: number[]; facultyIds?: string[]; programIds?: string[] };
      a.eligibility = { enrollmentYears: [...(e.enrollmentYears ?? [])], facultyIds: [...(e.facultyIds ?? [])], programIds: [...(e.programIds ?? [])] };
    }
    a.capacity = capacity;
    if (known.sessions !== undefined) a.sessions = sessionsFrom(known.sessions, a.sessions, () => `s-${id}-${++sessionSeq}`);
    a.cancellationDeadline = computeCancellationDeadline(a.sessions);
    a.version += 1;
    a.updatedAt = nowIso();

    const edited = changed(stored, comparable(a));
    if (edited.count > 0) recordChange(db, { actorId: user.id, activityId: id, action: "activity.update", reason: "Activity edited", before: edited.before, after: edited.after });
    if (excess > 0) recordChange(db, { actorId: user.id, activityId: id, action: "activity.capacity_reduction_confirmed", reason: "Capacity reduced below the confirmed count", before: { confirmed }, after: { capacity } });

    const outcomes: { status: "queued"; recipientCount: number }[] = [];
    if (excess > 0) {
      const rows = m.registrations.filter((r) => r.activityId === id && r.status === "confirmed").sort((x, y) => y.registeredAt - x.registeredAt).slice(0, excess).reverse();
      const base = Math.min(1, ...m.registrations.map((r) => r.queue ?? Infinity).filter(Number.isFinite));
      rows.forEach((r, i) => {
        if (a.waitlistEnabled) { r.status = "waitlisted"; r.queue = base - (rows.length - i); } else r.status = "cancelled";
      });
      const type = a.waitlistEnabled ? "activity_capacity_waitlisted" : "activity_capacity_cancelled";
      const text = a.waitlistEnabled
        ? `Do hoạt động “${a.title}” giảm số lượng chỗ, đăng ký của bạn được chuyển sang danh sách chờ.`
        : `Do hoạt động “${a.title}” giảm số lượng chỗ, đăng ký của bạn đã bị hủy.`;
      outcomes.push(notify(m, id, type, text, rows.map((r) => r.userId)));
    }
    const after = JSON.stringify(a.sessions.map((x) => [x.startsAt, x.endsAt, x.location, x.accessMode, x.accessLink]));
    if (a.status !== "draft" && before !== after) outcomes.push(notify(m, id, "activity_schedule_changed", `Hoạt động “${a.title}” đã thay đổi lịch hoặc địa điểm. Vui lòng xem thông tin mới.`));
    writeDb(db);
    const notifications = outcomes.length > 0 ? { status: "queued" as const, recipientCount: outcomes.reduce((n, o) => n + o.recipientCount, 0), failedReason: null } : undefined;
    return etagged(a, { ...activityView(m, a, user.id), ...(notifications ? { notifications } : {}) });
  })),

  http.post(apiUrl("/manager/activities/:activityId/publish"), guarded("publishManagerActivity", async ({ request, params }, { user, db }: AuthContext) => {
    await delay();
    const s = scoped(db, String(params.activityId), user.id, true);
    if (s.kind === "res") return s.response;
    const version = requireVersion(request);
    if (typeof version !== "number") return version;
    const m = ensureManager(db);
    const a = s.activity;
    if (a.status !== "draft") return problem(409, "INVALID_TRANSITION", `This activity is ${a.status}; it cannot move to that state`, { allowed: allowedTransitions(a.status) });
    if (version !== a.version) return problem(412, "PRECONDITION_FAILED", "The activity was changed by someone else, review the latest values", { current: activityView(m, a, user.id) }, { ETag: `"${a.version}"` });
    const errors = publishReadiness(toDraft(a), SEMESTERS);
    if (errors.length > 0) return fail(422, "NOT_PUBLISHABLE", "The activity cannot be published yet", errors);
    const body = await request.json().catch(() => null);
    const selection = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
    const fields = ["semesterId", "policyKey", "interpretationRevision", "packageDigest", "mode", "publicationRef", "reason"];
    if (selection?.mode === 'required_numeric_base') fields.push('ruleKey');
    if (!selection || typeof selection.mode !== "string" || !['required_numeric_base', 'participation_only'].includes(selection.mode) ||
        Object.keys(selection).length !== fields.length ||
        fields.some(key => typeof selection[key] !== "string" || !selection[key].trim())) {
      return fail(422, "VALIDATION_FAILED", "Select a scoring policy");
    }
    a.status = "published";
    a.wasPublished = true;
    a.version += 1;
    a.updatedAt = nowIso();
    recordChange(db, { actorId: user.id, activityId: a.activityId, action: "activity.publish", reason: "Status draft to published", before: { status: "draft" }, after: { status: "published" } });
    writeDb(db);
    return etagged(a, activityView(m, a, user.id));
  })),

  http.post(apiUrl("/manager/activities/:activityId/transitions"), guarded("transitionManagerActivity", async ({ request, params }, { user, db }: AuthContext) => {
    await delay();
    const s = scoped(db, String(params.activityId), user.id, true);
    if (s.kind === "res") return s.response;
    const version = requireVersion(request);
    if (typeof version !== "number") return version;
    const m = ensureManager(db);
    const a = s.activity;
    const body = (await request.json().catch(() => ({}))) as unknown;
    const to = isRecord(body) ? body.to : undefined;
    if (typeof to !== "string" || !["ongoing", "completed", "cancelled"].includes(to)) return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "to", code: "INVALID_VALUE", message: "Use one of: ongoing, completed, cancelled" }]);
    if (a.status === "completed" || a.status === "cancelled") return fail(409, "ACTIVITY_CLOSED", `A ${a.status} activity can no longer be changed`);
    if (version !== a.version) return problem(412, "PRECONDITION_FAILED", "The activity was changed by someone else, review the latest values", { current: activityView(m, a, user.id) }, { ETag: `"${a.version}"` });
    if (!canTransition(a.status, to)) return problem(409, "INVALID_TRANSITION", `This activity is ${a.status}; it cannot move to that state`, { allowed: allowedTransitions(a.status) });
    const previous = a.status;
    a.status = to as MockActivity["status"];
    a.version += 1;
    a.updatedAt = nowIso();
    recordChange(db, { actorId: user.id, activityId: a.activityId, action: "activity.transition", reason: `Status ${previous} to ${to}`, before: { status: previous }, after: { status: to } });
    const notifications = to === "cancelled" && previous !== "draft" ? { ...notify(m, a.activityId, "activity_cancelled", `Hoạt động “${a.title}” đã bị hủy.`), failedReason: null } : undefined;
    writeDb(db);
    return etagged(a, { ...activityView(m, a, user.id), ...(notifications ? { notifications } : {}) });
  })),

  http.get(apiUrl("/manager/organizations"), guarded("listManagerActivities", async (_info, { user, db }: AuthContext) => {
    await delay();
    const m = ensureManager(db);
    const own = new Map(m.members.filter((x) => x.userId === user.id && x.scopeLevel && isActiveMember(x)).map((x) => [x.organizationId, x.scopeLevel!]));
    const items: ScopeRow[] = memberOrgs(m, user.id)
      .filter((id) => MOCK_ORGANIZATIONS.find((o) => o.id === id)?.isActive !== false)
      .map((id) => ({
        organizationId: id, name: orgName(id), type: MOCK_ORGANIZATIONS.find((o) => o.id === id)?.type ?? "department",
        scopeLevel: own.get(id) ?? null, parentOrganizationId: ORGANIZATION_PARENT[id] ?? null, via: own.has(id) ? ("membership" as const) : ("descendant" as const),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return ok({ items, summary: scopeSummary(items) });
  })),

  http.get(apiUrl("/manager/faculties"), guarded("listManagerActivities", async (_info, { db }: AuthContext) => {
    await delay();
    return ok({ items: db.faculties.map((f) => ({ facultyId: f.id, code: f.code, name: f.name })) });
  })),

  http.get(apiUrl("/manager/categories"), guarded("listManagerActivities", async () => {
    await delay();
    return ok({ items: [{ categoryId: "1", name: "Volunteering" }, { categoryId: "2", name: "Research" }] });
  })),

  http.get(apiUrl("/manager/semesters"), guarded("listManagerActivities", async () => {
    await delay();
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    return ok({
      items: [...MOCK_SEMESTERS].sort((a, b) => b.startDate.localeCompare(a.startDate)).map((s) => ({
        semesterId: s.id, code: s.code, name: semesterName(s.code), startDate: s.startDate, endDate: s.endDate, isCurrent: s.startDate <= today && s.endDate >= today,
      })),
    });
  })),

  http.get(apiUrl("/activities/:activityId"), withFailureSwitch("listManagerActivities", withAuth(async ({ params }, { user, db }: AuthContext) => {
    await delay();
    const m = ensureManager(db);
    const id = String(params.activityId);
    const a = studentVisible(m, user, id);
    if (!a) return fail(404, "NOT_FOUND", "This activity does not exist");
    // The server answers this route with its ServiceResponse envelope (payload.data), which the student page reads; `data` stays
    // for the mock's older readers.
    const view = studentDetailView(m, a, user, db);
    return HttpResponse.json({ success: true, statusCode: 200, payload: { message: "OK (OK)", data: view }, data: view });
  })))
];

// Used by the readers below to avoid re-reading the store in handlers of other files.
/**
 * The activity as this student may see it, or null: never a draft, a cancelled one only if it was published, and only when the student is
 * eligible (D-007, D-052). The download of an attachment uses the same rule.
 */
export function studentVisible(m: MockManager, user: { id: string; facultyId: string | null }, id: string): MockActivity | null {
  const a = m.activities.find((x) => x.activityId === id);
  if (!a || a.status === "draft" || (a.status === "cancelled" && !a.wasPublished && !m.registrations.some((r) => r.activityId === id))) return null;
  const year = m.enrollmentYears[user.id];
  if (a.eligibility.facultyIds.length > 0 && !(user.facultyId && a.eligibility.facultyIds.includes(user.facultyId))) return null;
  if (a.eligibility.enrollmentYears.length > 0 && !(year && a.eligibility.enrollmentYears.includes(year))) return null;
  return a;
}

export function readManager(): MockManager {
  return ensureManager(readDb());
}
