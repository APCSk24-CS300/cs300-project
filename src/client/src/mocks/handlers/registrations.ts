import { isMockFollowed, wasMockActivityPreviouslyPublished } from "@/mocks/handlers/activity-discovery";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { readDb } from "@/mocks/db/store";
import type { MockDb, MockUser } from "@/mocks/db/types";
import {
  MOCK_DESCRIPTION_IMAGE_ID,
  readRegistrationDb,
  updateRegistrationDb,
  type MockActivity,
  type MockRegistration,
  type MockRegistrationDb,
  type MockSession,
} from "@/mocks/db/registration-store";
import { delay } from "@/mocks/utils/latency";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";
import { hubFail, hubOk, type HubFieldError } from "@/mocks/utils/service-response";
import { withAuth, type AuthContext } from "@/mocks/handlers/guards";
import { textToDoc } from "@/libs/rich-document";
import { ensureManager } from "@/mocks/db/manager-activities";
import { fail } from "@/mocks/utils/envelope";

/**
 * Activity Registration (UC-10..UC-14), answering like src/server RegistrationRoute / RegistrationController /
 * RegistrationService (src/specs/006-activity-registration/contracts/registration-api.md):
 *   token → permission → content type → rules. Errors use the backend ServiceResponse envelope with the
 * machine code in `payload.data.details[].code`.
 */

const REGISTRATION_CREATE = "registration.create";
const REGISTRATION_REVIEW = "registration.review";
const ACTIVE = ["pending_approval", "confirmed", "waitlisted"];
const VISIBLE = ["published", "ongoing", "completed"];
const DEFAULT_CANCELLATION_MS = 72 * 3_600_000;
/** A placeholder picture for the seeded description image (mock data only). */
const DESCRIPTION_IMAGE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="450" fill="#e6eeff"/><circle cx="400" cy="200" r="70" fill="#c7d5f5"/><text x="400" y="340" font-family="sans-serif" font-size="28" text-anchor="middle" fill="#1e3f9b">Green Campus Cleanup</text></svg>';
const ACTIVITY_NOT_FOUND = "This activity does not exist or is not available";
const REGISTRATION_NOT_FOUND = "This registration does not exist";

type Info = Parameters<HttpResponseResolver>[0];
type Resolver = (info: Info, ctx: AuthContext) => Promise<Response>;

function requirePermission(code: string, resolver: Resolver) {
  return withAuth(async (info, ctx) => {
    if (!permissionsOf(ctx.db, ctx.user).includes(code)) {
      return hubFail(403, "You do not have permission to do this");
    }
    await delay();
    return resolver(info, ctx);
  });
}

function isJson(request: Request): boolean {
  return (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() === "application/json";
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const conflict = (message: string, code: string, field = "activity") => hubFail(409, message, [{ field, code, message }]);
const time = (value: string) => Date.parse(value);
const when = (value: string) =>
  new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "medium", timeStyle: "short" });

// ---------- derived values (same rules as RegistrationService) ----------

interface Student {
  id: string;
  fullName: string;
  email: string;
  facultyId: string;
  facultyName: string;
  enrollmentYear: number;
}

function studentOf(db: MockDb, rdb: MockRegistrationDb, userId: string): Student | null {
  const facultyName = (id: string) => db.faculties.find((f) => f.id === id)?.name ?? id;
  const user = db.users.find((u) => u.id === userId);
  if (user) {
    if (user.role !== "student" || !user.facultyId) return null;
    const year = user.studentNumber ? 2000 + Number(user.studentNumber.slice(0, 2)) : 2024;
    return { id: user.id, fullName: user.fullName, email: user.email, facultyId: user.facultyId, facultyName: facultyName(user.facultyId), enrollmentYear: year };
  }
  const profile = rdb.students.find((s) => s.id === userId);
  return profile ? { ...profile, facultyName: facultyName(profile.facultyId) } : null;
}

const regsOf = (rdb: MockRegistrationDb, activityId: string) => rdb.registrations.filter((r) => r.activityId === activityId);
const confirmedOf = (rdb: MockRegistrationDb, activityId: string) => regsOf(rdb, activityId).filter((r) => r.status === "confirmed");
const sessionsOf = (a: MockActivity) => [...a.sessions].sort((x, y) => time(x.startsAt) - time(y.startsAt));
const sessionConfirmed = (rdb: MockRegistrationDb, a: MockActivity, s: MockSession) =>
  confirmedOf(rdb, a.id).filter((r) => r.sessionIds.includes(s.id)).length;
const offersWaitlist = (a: MockActivity) => a.waitlistEnabled && a.sessions.length === 1;
const isEligible = (a: MockActivity, student: Student | null) =>
  student !== null && (a.eligibleFacultyIds.length === 0 || a.eligibleFacultyIds.includes(student.facultyId));
const windowOpen = (a: MockActivity, now: number) =>
  a.status === "published" && time(a.registrationOpensAt) <= now && now < time(a.registrationClosesAt);

/** Seats still free; no seat limit counts as unlimited (UC-18 A12), still capped by a single session's own limit. */
function freeSeats(rdb: MockRegistrationDb, a: MockActivity): number {
  let free = a.capacity === null ? Number.POSITIVE_INFINITY : a.capacity - confirmedOf(rdb, a.id).length;
  if (a.sessions.length === 1 && a.sessions[0]!.capacity !== null) {
    free = Math.min(free, a.sessions[0]!.capacity - sessionConfirmed(rdb, a, a.sessions[0]!));
  }
  return Math.max(0, free);
}

function state(rdb: MockRegistrationDb, a: MockActivity, now: number) {
  if (a.status === "published" && now < time(a.registrationOpensAt)) return "upcoming";
  if (!windowOpen(a, now)) return "closed";
  return freeSeats(rdb, a) === 0 ? "full" : "open";
}

function deadline(a: MockActivity): string {
  if (a.cancellationDeadline) return a.cancellationDeadline;
  const first = sessionsOf(a)[0];
  return first ? new Date(time(first.startsAt) - DEFAULT_CANCELLATION_MS).toISOString() : a.registrationClosesAt;
}

function queuePosition(rdb: MockRegistrationDb, r: MockRegistration): number | null {
  if (r.status !== "waitlisted") return null;
  return regsOf(rdb, r.activityId).filter((w) => w.status === "waitlisted" && (w.queueSequence ?? 0) <= (r.queueSequence ?? 0)).length;
}

const selected = (s: MockSession) => ({ id: s.id, startsAt: s.startsAt, endsAt: s.endsAt, location: s.location });

function summary(rdb: MockRegistrationDb, a: MockActivity, userId: string, now: number) {
  const sessions = sessionsOf(a);
  const mine = regsOf(rdb, a.id).find((r) => r.userId === userId && ACTIVE.includes(r.status));
  const end = sessions.reduce<string | null>((max, s) => (!max || time(s.endsAt) > time(max) ? s.endsAt : max), null);
  return {
    id: a.id, title: a.title, category: a.category, organization: a.organization,
    startsAt: sessions[0]?.startsAt ?? null, endsAt: end, location: sessions[0]?.location ?? null,
    sessionCount: sessions.length, capacity: a.capacity, confirmedCount: confirmedOf(rdb, a.id).length,
    availableSeats: a.capacity === null ? null : freeSeats(rdb, a), waitlistEnabled: offersWaitlist(a),
    waitlistCount: regsOf(rdb, a.id).filter((r) => r.status === "waitlisted").length,
    registrationOpensAt: a.registrationOpensAt, registrationClosesAt: a.registrationClosesAt,
    registrationState: state(rdb, a, now),
    myRegistration: mine ? { id: mine.id, status: mine.status, queuePosition: queuePosition(rdb, mine) } : null,
  };
}

function detail(db: MockDb, rdb: MockRegistrationDb, a: MockActivity, userId: string, now: number) {
  const base = summary(rdb, a, userId, now);
  const student = studentOf(db, rdb, userId);
  const eligible = isEligible(a, student);
  return {
    ...base,
    description: a.description, descriptionDoc: a.descriptionDoc ?? textToDoc(a.description ?? ''), eligibilityNotes: a.eligibilityNotes,
    eligibleFaculties: a.eligibleFacultyIds.map((id) => ({ id, name: db.faculties.find((f) => f.id === id)?.name ?? id })),
    // Like the server: unknown (null) when the caller has no student record.
    eligible: student ? eligible : null,
    sessions: sessionsOf(a).map((s) => ({ ...selected(s), capacity: s.capacity, confirmedCount: sessionConfirmed(rdb, a, s) })),
    minSessionsRequired: a.minSessionsRequired,
    cancellationDeadline: deadline(a),
    waitlistAvailable: base.registrationState === "full" && offersWaitlist(a) && student !== null && eligible && !base.myRegistration,
  };
}

function myView(rdb: MockRegistrationDb, r: MockRegistration, now: number) {
  const a = rdb.activities.find((x) => x.id === r.activityId);
  const cutoff = a ? deadline(a) : null;
  const live = a !== undefined && (a.status === "published" || a.status === "ongoing");
  return {
    id: r.id, activityId: r.activityId, activityTitle: a?.title ?? r.activityId, activityStatus: a?.status ?? "cancelled",
    status: r.status, attemptNumber: r.attemptNumber, registeredAt: r.registeredAt, confirmedAt: r.confirmedAt,
    waitlistedAt: r.waitlistedAt, queuePosition: queuePosition(rdb, r),
    sessions: a ? sessionsOf(a).filter((s) => r.sessionIds.includes(s.id)).map(selected) : [],
    cancellationDeadline: cutoff,
    canCancel: r.status === "confirmed" && live && cutoff !== null && now < time(cutoff),
    canLeaveWaitlist: r.status === "waitlisted",
  };
}

function managedView(rdb: MockRegistrationDb, a: MockActivity) {
  const regs = regsOf(rdb, a.id);
  return {
    id: a.id, title: a.title, status: a.status, startsAt: sessionsOf(a)[0]?.startsAt ?? null, capacity: a.capacity,
    confirmedCount: regs.filter((r) => r.status === "confirmed").length,
    waitlistedCount: regs.filter((r) => r.status === "waitlisted").length,
    cancelledCount: regs.filter((r) => r.status === "cancelled").length,
    waitlistEnabled: offersWaitlist(a), registrationOpensAt: a.registrationOpensAt, registrationClosesAt: a.registrationClosesAt,
  };
}

function insert(rdb: MockRegistrationDb, a: MockActivity, userId: string, status: "confirmed" | "waitlisted", sessionIds: string[], now: number) {
  const at = new Date(now).toISOString();
  const r: MockRegistration = {
    id: String(rdb.nextRegistrationId++), activityId: a.id, userId,
    attemptNumber: regsOf(rdb, a.id).filter((x) => x.userId === userId).length + 1,
    status, registeredAt: at, waitlistedAt: status === "waitlisted" ? at : null, confirmedAt: status === "confirmed" ? at : null,
    queueSequence: status === "waitlisted" ? rdb.nextQueueSequence++ : null, sessionIds, decidedBy: null,
  };
  rdb.registrations.push(r);
  return r;
}

/** FIFO promotion with eligibility re-check (BR-REG-07/08). */
function promote(db: MockDb, rdb: MockRegistrationDb, a: MockActivity, now: number): number {
  if (!offersWaitlist(a)) return 0;
  let promoted = 0;
  const waiting = regsOf(rdb, a.id).filter((r) => r.status === "waitlisted").sort((x, y) => (x.queueSequence ?? 0) - (y.queueSequence ?? 0));
  for (const entry of waiting) {
    if (freeSeats(rdb, a) <= 0) break;
    if (!isEligible(a, studentOf(db, rdb, entry.userId))) continue;
    entry.status = "confirmed";
    entry.confirmedAt = new Date(now).toISOString();
    if (entry.sessionIds.length === 0) entry.sessionIds = a.sessions.map((s) => s.id);
    rdb.notifications.push({ userId: entry.userId, activityId: a.id, type: "registration.promoted",
      message: `A place opened up in "${a.title}". Your registration is now confirmed.` });
    promoted++;
  }
  return promoted;
}

// ---------- register (UC-10 / UC-13) ----------

function parseRegisterBody(body: unknown): { ok: true; value: { sessionIds: string[]; joinWaitlist: boolean; acknowledgeConflicts: boolean } } | { ok: false; errors: HubFieldError[] } {
  if (body === undefined) return { ok: true, value: { sessionIds: [], joinWaitlist: false, acknowledgeConflicts: false } };
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: [{ field: "body", code: "INVALID_TYPE", message: "Send a JSON object" }] };
  }
  const record = body as Record<string, unknown>;
  const errors: HubFieldError[] = [];
  const ids = record.sessionIds;
  if (ids !== undefined && (!Array.isArray(ids) || !ids.every((id) => typeof id === "string" && /^[1-9][0-9]*$/.test(id)))) {
    errors.push({ field: "sessionIds", code: "INVALID_TYPE", message: "Choose sessions from the list" });
  }
  for (const flag of ["joinWaitlist", "acknowledgeConflicts"]) {
    if (record[flag] !== undefined && typeof record[flag] !== "boolean") errors.push({ field: flag, code: "INVALID_TYPE", message: "Use true or false" });
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      sessionIds: [...new Set((ids as string[] | undefined) ?? [])],
      joinWaitlist: record.joinWaitlist === true,
      acknowledgeConflicts: record.acknowledgeConflicts === true,
    },
  };
}

function register(db: MockDb, user: MockUser, activityId: string, input: { sessionIds: string[]; joinWaitlist: boolean; acknowledgeConflicts: boolean }) {
  return updateRegistrationDb<Response>((rdb) => {
    const now = Date.now();
    const a = rdb.activities.find((x) => x.id === activityId);
    if (!a || !VISIBLE.includes(a.status)) return hubFail(404, ACTIVITY_NOT_FOUND);
    if (!windowOpen(a, now)) return conflict("Registration for this activity is closed", "REGISTRATION_CLOSED");
    if (!isEligible(a, studentOf(db, rdb, user.id))) return conflict("You do not meet the participation requirements of this activity", "NOT_ELIGIBLE");
    const existing = regsOf(rdb, a.id).find((r) => r.userId === user.id && ACTIVE.includes(r.status));
    if (existing) {
      return conflict(existing.status === "waitlisted" ? "You are already on the waiting list of this activity" : "You are already registered for this activity", "ALREADY_REGISTERED");
    }

    const sessions = sessionsOf(a);
    const labels = sessions.map((s) => `${when(s.startsAt)} at ${s.location}`).join("; ");
    if (input.sessionIds.some((id) => !sessions.some((s) => s.id === id))) {
      return hubFail(400, "A selected session is not available", [{ field: "sessionIds", code: "INVALID_SESSION", message: `Choose from: ${labels}` }]);
    }
    let chosen = sessions;
    if (sessions.length > 1) {
      if (input.sessionIds.length === 0) {
        return hubFail(400, "Choose at least one session", [{ field: "sessionIds", code: "SESSION_REQUIRED", message: "Choose at least one session" }]);
      }
      chosen = sessions.filter((s) => input.sessionIds.includes(s.id));
    }

    const warnings: { code: string; message: string }[] = [];
    if (sessions.length > 1 && a.minSessionsRequired !== null && chosen.length < a.minSessionsRequired) {
      warnings.push({ code: "BELOW_MIN_SESSIONS", message: `You selected ${chosen.length} of the ${a.minSessionsRequired} sessions needed for training-score credit` });
    }

    const activityFull = a.capacity !== null && a.capacity - confirmedOf(rdb, a.id).length <= 0;
    const fullSessions = chosen.filter((s) => s.capacity !== null && sessionConfirmed(rdb, a, s) >= s.capacity);
    if (activityFull || fullSessions.length > 0) {
      if (offersWaitlist(a)) {
        if (!input.joinWaitlist) return conflict("This activity is full. You can join its waiting list", "WAITLIST_AVAILABLE");
        const entry = insert(rdb, a, user.id, "waitlisted", chosen.map((s) => s.id), now);
        return hubOk({ registration: myView(rdb, entry, now), warnings }, 201, { Location: `/api/v1/registrations/${entry.id}` });
      }
      if (!activityFull) {
        return hubFail(409, "A selected session is full", fullSessions.map((s) => (
          { field: "sessionIds", code: "SESSION_FULL", message: `The session on ${when(s.startsAt)} at ${s.location} is full` })));
      }
      return conflict("This activity is full", "ACTIVITY_FULL");
    }

    // BR-REG-14: overlaps with the student's other Confirmed registrations
    const overlaps: HubFieldError[] = [];
    const titles = new Set<string>();
    for (const other of rdb.registrations) {
      if (other.userId !== user.id || other.status !== "confirmed" || other.activityId === a.id) continue;
      const otherActivity = rdb.activities.find((x) => x.id === other.activityId);
      if (!otherActivity) continue;
      for (const s of otherActivity.sessions) {
        if (other.sessionIds.length > 0 && !other.sessionIds.includes(s.id)) continue;
        for (const c of chosen) {
          if (time(c.startsAt) < time(s.endsAt) && time(s.startsAt) < time(c.endsAt)) {
            titles.add(otherActivity.title);
            overlaps.push({ field: "sessionIds", code: "SCHEDULE_CONFLICT", message: `Overlaps with "${otherActivity.title}" (${when(s.startsAt)})` });
          }
        }
      }
    }
    if (overlaps.length > 0 && !input.acknowledgeConflicts) {
      return hubFail(409, "This activity overlaps with your other registrations", overlaps);
    }
    if (overlaps.length > 0) warnings.push({ code: "SCHEDULE_CONFLICT", message: `This overlaps with ${[...titles].join(", ")}` });

    const registration = insert(rdb, a, user.id, "confirmed", chosen.map((s) => s.id), now);
    return hubOk({ registration: myView(rdb, registration, now), warnings }, 201, { Location: `/api/v1/registrations/${registration.id}` });
  });
}

function ownRegistration(rdb: MockRegistrationDb, id: unknown, userId: string): MockRegistration | Response {
  const r = typeof id === "string" ? rdb.registrations.find((x) => x.id === id) : undefined;
  if (!r) return hubFail(404, REGISTRATION_NOT_FOUND);
  if (r.userId !== userId) return hubFail(403, "You can only access your own registrations");
  return r;
}

export const registrationHandlers = [
  http.get(apiUrl("/activities/open"), requirePermission(REGISTRATION_CREATE, async (_info, { user }) => {
    const rdb = readRegistrationDb();
    const now = Date.now();
    const list = rdb.activities
      .filter((a) => a.status === "published" && now < time(a.registrationClosesAt))
      .sort((x, y) => time(x.registrationClosesAt) - time(y.registrationClosesAt) || x.title.localeCompare(y.title))
      .map((a) => summary(rdb, a, user.id, now));
    return hubOk(list);
  })),

  // The inline image of a seeded rich description (registration-store activities only; others fall through to the manager mock).
  http.get(apiUrl("/activities/:activityId/attachments/:attachmentId"), async ({ params }) => {
    const a = readRegistrationDb().activities.find((x) => x.id === params.activityId);
    if (!a || !a.descriptionDoc || params.attachmentId !== MOCK_DESCRIPTION_IMAGE_ID) return undefined;
    return new HttpResponse(DESCRIPTION_IMAGE_SVG, { headers: { "Content-Type": "image/svg+xml" } });
  }),

  // A homepage visitor can read visible activity details without a session. Signed-in requests
  // continue to the authenticated handler below so the response can include their own state.
  http.get(apiUrl("/activities/:activityId"), async (info) => {
    if (info.request.headers.has("authorization")) return undefined;
    const { params } = info;
    const rdb = readRegistrationDb();
    const a = rdb.activities.find((x) => x.id === params.activityId);
    if (!a) return ensureManager(readDb()).activities.some(row=>row.activityId===params.activityId) ? undefined : fail(404,"NOT_FOUND",ACTIVITY_NOT_FOUND);
    if (!VISIBLE.includes(a.status) && !(a.status === "cancelled" && (a.wasPublished || wasMockActivityPreviouslyPublished(a.id)))) return hubFail(404, ACTIVITY_NOT_FOUND);
    const db = readDb();
    const now = Date.now();
    const base = detail(db, rdb, a, "", now);
    return hubOk({
      ...base,
      semester: { id: 1, name: "Current semester", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 120 * 86400000).toISOString() },
      activityStatus: a.status,
      semesters: [{id:1,name:"Current semester",startsAt:new Date().toISOString(),endsAt:new Date(Date.now()+120*86400000).toISOString()}],
      scoringSemester: {id:1,name:"Current semester"},
      topic: a.id === "ACT-M01" ? "a" : "neither",
      eligibleEnrollmentYears: [],
      minAttendedSessions: null,
      score: a.id === "ACT-M01" ? { basePoints: 5, criterionId: "99", criterion: "Community Service" } : null,
      announcements: [],
      isFollowed: null,
      sessions: base.sessions.map((session) => ({ ...session, accessMode: "offline", accessLink: null })),
    });
  }),

  http.get(apiUrl("/activities/:activityId"), withAuth(async ({ params }, { db, user }) => {
    if (!(["student","manager"] as string[]).includes(user.role??"")) return hubFail(403,"Forbidden");
    const rdb = readRegistrationDb();
    const a = rdb.activities.find((x) => x.id === params.activityId);
    if (!a) return ensureManager(db).activities.some(row=>row.activityId===params.activityId) ? undefined : fail(404,"NOT_FOUND",ACTIVITY_NOT_FOUND);
    if (!VISIBLE.includes(a.status) && !(a.status === "cancelled" && (a.wasPublished || wasMockActivityPreviouslyPublished(a.id)))) return hubFail(404, ACTIVITY_NOT_FOUND);
    return hubOk({ ...detail(db, rdb, a, user.id, Date.now()), activityStatus:a.status, semester:{id:1,name:"Current semester",startsAt:new Date().toISOString(),endsAt:new Date(Date.now()+120*86400000).toISOString()}, semesters:[{id:1,name:"Current semester",startsAt:new Date().toISOString(),endsAt:new Date(Date.now()+120*86400000).toISOString()}], scoringSemester:{id:1,name:"Current semester"}, topic:a.id==="ACT-M01"?"a":"neither", eligibleEnrollmentYears:[], minAttendedSessions:null, score:a.id==="ACT-M01"?{basePoints:5,criterionId:"99",criterion:"Community Service"}:null, announcements:[], isFollowed:user.role==="student"?isMockFollowed(user.id,a.id):null, sessions: detail(db,rdb,a,user.id,Date.now()).sessions.map(s=>({...s,accessMode:"offline",accessLink:null})) });
  })),

  http.post(apiUrl("/activities/:activityId/registrations"), requirePermission(REGISTRATION_CREATE, async ({ request, params }, { db, user }) => {
    if (!isJson(request)) return hubFail(415, "Content-Type must be application/json");
    const parsed = parseRegisterBody(await readJson(request));
    if (!parsed.ok) return hubFail(400, "Invalid registration", parsed.errors);
    return register(db, user, String(params.activityId), parsed.value);
  })),

  http.get(apiUrl("/registrations/me"), requirePermission(REGISTRATION_CREATE, async (_info, { user }) => {
    const rdb = readRegistrationDb();
    const now = Date.now();
    const list = rdb.registrations
      .filter((r) => r.userId === user.id)
      .sort((x, y) => time(y.registeredAt) - time(x.registeredAt) || Number(y.id) - Number(x.id))
      .map((r) => myView(rdb, r, now));
    return hubOk(list);
  })),

  http.get(apiUrl("/registrations/:registrationId"), requirePermission(REGISTRATION_CREATE, async ({ params }, { user }) => {
    const rdb = readRegistrationDb();
    const r = ownRegistration(rdb, params.registrationId, user.id);
    return r instanceof Response ? r : hubOk(myView(rdb, r, Date.now()));
  })),

  http.post(apiUrl("/registrations/:registrationId/cancel"), requirePermission(REGISTRATION_CREATE, async ({ params }, { db, user }) =>
    updateRegistrationDb<Response>((rdb) => {
      const now = Date.now();
      const r = ownRegistration(rdb, params.registrationId, user.id);
      if (r instanceof Response) return r;
      const a = rdb.activities.find((x) => x.id === r.activityId)!;
      const live = a.status === "published" || a.status === "ongoing";
      if (r.status !== "confirmed" || !live) {
        return conflict(`This registration is ${r.status.replace("_", " ")} and cannot be cancelled`, "INVALID_STATE", "registration");
      }
      const cutoff = deadline(a);
      if (now >= time(cutoff)) return conflict(`The cancellation period ended on ${when(cutoff)}`, "CANCELLATION_CLOSED", "registration");
      r.status = "cancelled";
      promote(db, rdb, a, now);
      return hubOk(myView(rdb, r, now));
    }),
  )),

  http.delete(apiUrl("/registrations/:registrationId"), requirePermission(REGISTRATION_CREATE, async ({ params }, { user }) =>
    updateRegistrationDb<Response>((rdb) => {
      const r = ownRegistration(rdb, params.registrationId, user.id);
      if (r instanceof Response) return r;
      if (r.status !== "waitlisted") return conflict("Only a waiting-list entry can be removed this way", "INVALID_STATE", "registration");
      rdb.registrations = rdb.registrations.filter((x) => x.id !== r.id);
      return new HttpResponse(null, { status: 204 });
    }),
  )),

  http.get(apiUrl("/manager/registrations/activities"), requirePermission(REGISTRATION_REVIEW, async (_info, { user }) => {
    const rdb = readRegistrationDb();
    const list = rdb.activities
      .filter((a) => a.managerIds.includes(user.id) && a.status !== "draft")
      .sort((x, y) => time(sessionsOf(x)[0]?.startsAt ?? "9999") - time(sessionsOf(y)[0]?.startsAt ?? "9999") || x.title.localeCompare(y.title))
      .map((a) => managedView(rdb, a));
    return hubOk(list);
  })),

  http.get(apiUrl("/manager/activities/:activityId/registrations"), requirePermission(REGISTRATION_REVIEW, async ({ request, params }, { db, user }) => {
    const rdb = readRegistrationDb();
    const a = rdb.activities.find((x) => x.id === params.activityId);
    if (!a) return hubFail(404, ACTIVITY_NOT_FOUND);
    if (!a.managerIds.includes(user.id)) return hubFail(403, "You are not assigned to manage this activity");

    const query = new URL(request.url).searchParams;
    const status = query.get("status") || undefined;
    const facultyId = query.get("facultyId") || undefined;
    const year = query.get("enrollmentYear") || undefined;
    const q = query.get("q")?.trim().toLowerCase() || undefined;
    const errors: HubFieldError[] = [];
    if (status && !["confirmed", "waitlisted", "cancelled"].includes(status)) errors.push({ field: "status", code: "INVALID_TYPE", message: "Use confirmed, waitlisted or cancelled" });
    if (year && !/^[0-9]{4}$/.test(year)) errors.push({ field: "enrollmentYear", code: "INVALID_TYPE", message: "Use a 4-digit year" });
    if (errors.length) return hubFail(400, "Invalid filters", errors);

    const rank = (r: MockRegistration) => (r.status === "confirmed" ? 0 : r.status === "waitlisted" ? 1 : 2);
    const items = regsOf(rdb, a.id)
      .map((r) => ({ r, student: studentOf(db, rdb, r.userId) }))
      .filter((x): x is { r: MockRegistration; student: Student } => x.student !== null)
      .filter(({ r }) => !status || r.status === status)
      .filter(({ student }) => !facultyId || student.facultyId === facultyId)
      .filter(({ student }) => !year || student.enrollmentYear === Number(year))
      .filter(({ student }) => !q || [student.fullName, student.email, student.id].some((v) => v.toLowerCase().includes(q)))
      .sort((x, y) => rank(x.r) - rank(y.r)
        || (x.r.status === "waitlisted" && y.r.status === "waitlisted" ? (x.r.queueSequence ?? 0) - (y.r.queueSequence ?? 0) : 0)
        || time(x.r.registeredAt) - time(y.r.registeredAt))
      .map(({ r, student }) => ({
        id: r.id, status: r.status, attemptNumber: r.attemptNumber, registeredAt: r.registeredAt, confirmedAt: r.confirmedAt,
        queuePosition: queuePosition(rdb, r), student,
        sessions: sessionsOf(a).filter((s) => r.sessionIds.includes(s.id)).map(selected),
      }));
    return hubOk({ activity: managedView(rdb, a), items });
  })),

  http.post(apiUrl("/manager/registrations/:registrationId/cancel"), requirePermission(REGISTRATION_REVIEW, async ({ request, params }, { db, user }) => {
    if (!isJson(request)) return hubFail(415, "Content-Type must be application/json");
    const body = await readJson(request);
    const raw = typeof body === "object" && body !== null ? (body as { reason?: unknown }).reason : undefined;
    const reason = typeof raw === "string" ? raw.trim() : "";
    if (!reason) return hubFail(400, "Invalid cancellation", [{ field: "reason", code: "REQUIRED", message: "Enter a reason for the cancellation" }]);
    if (reason.length > 500) return hubFail(400, "Invalid cancellation", [{ field: "reason", code: "TOO_LONG", message: "Use at most 500 characters" }]);

    return updateRegistrationDb<Response>((rdb) => {
      const now = Date.now();
      const r = rdb.registrations.find((x) => x.id === params.registrationId);
      if (!r) return hubFail(404, REGISTRATION_NOT_FOUND);
      const a = rdb.activities.find((x) => x.id === r.activityId)!;
      if (!a.managerIds.includes(user.id)) return hubFail(403, "You are not assigned to manage this activity");
      const end = sessionsOf(a).reduce<number | null>((max, s) => Math.max(max ?? 0, time(s.endsAt)), null);
      if (end !== null && now >= end) return conflict("This activity has ended; its registrations can no longer be cancelled", "CANCELLATION_CLOSED", "registration");

      if (r.status === "waitlisted") {
        rdb.registrations = rdb.registrations.filter((x) => x.id !== r.id);
        rdb.audit.push({ actorUserId: user.id, registrationId: r.id, action: "registration.waitlist_remove", reason });
        rdb.notifications.push({ userId: r.userId, activityId: a.id, type: "registration.waitlist_removed", message: `You were removed from the waiting list of "${a.title}". Reason: ${reason}` });
        return hubOk({ registrationId: r.id, outcome: "removed", promotedCount: 0 });
      }
      if (r.status !== "confirmed") return conflict("Only confirmed or waiting registrations can be cancelled", "INVALID_STATE", "registration");
      r.status = "cancelled";
      r.decidedBy = user.id;
      rdb.audit.push({ actorUserId: user.id, registrationId: r.id, action: "registration.cancel", reason });
      rdb.notifications.push({ userId: r.userId, activityId: a.id, type: "registration.cancelled_by_manager", message: `Your registration for "${a.title}" was cancelled by the activity manager. Reason: ${reason}` });
      const promotedCount = promote(db, rdb, a, now);
      return hubOk({ registrationId: r.id, outcome: "cancelled", promotedCount });
    });
  })),
];
