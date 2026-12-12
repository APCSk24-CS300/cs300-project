import { http } from "msw";
import { recordChange } from "@/mocks/db/activity-history";
import { ensureManager, inlineImageIdsOf, scopeOf, type MockAnnouncement } from "@/mocks/db/manager-activities";
import { writeDb } from "@/mocks/db/store";
import type { MockDb, OperationName } from "@/mocks/db/types";
import { withAuth, withFailureSwitch, type AuthContext } from "@/mocks/handlers/guards";
import type { FieldError } from "@/mocks/utils/activity-rules";
import { fail, ok } from "@/mocks/utils/envelope";
import { textToDoc } from "@/mocks/utils/rich-document";
import { readRichField } from "@/mocks/utils/rich-text";
import type { RichDoc } from "@/libs/rich-document";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";

/**
 * Announcements of an activity (spec 007, UC-19) in the mock: the same scope, validation, state and notice rules as the server. The notice step
 * runs after the announcement is stored; `manager.failNotices` makes it fail so the "published, but the notices failed, retry" path can be tested.
 */

const guarded = (op: OperationName, resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch(op, withAuth(resolver, { requireRole: "manager" }));

type Scope = { ok: true; title: string; status: string } | { ok: false; response: Response };

function scope(db: MockDb, activityId: string, userId: string, write: boolean): Scope {
  const m = ensureManager(db);
  const a = m.activities.find((x) => x.activityId === activityId);
  const { organizationIds, office } = scopeOf(m, userId);
  if (!a || !organizationIds.includes(a.organizationId)) return { ok: false, response: fail(404, "NOT_FOUND", "This activity does not exist") };
  if (write && !m.links.includes(`${userId}|${activityId}`) && !office) return { ok: false, response: fail(403, "FORBIDDEN", "You do not have permission to perform this operation.") };
  return { ok: true, title: a.title, status: a.status };
}

const view = (a: MockAnnouncement) => ({ announcementId: a.announcementId, activityId: a.activityId, title: a.title, message: a.message, bodyDoc: a.bodyDoc ?? textToDoc(a.message), publishedAt: a.publishedAt, authorName: null });

/** One notification per distinct confirmed or waitlisted registrant and follower who does not have this announcement yet. Returns how many people it concerns. */
function notify(db: MockDb, activityId: string, a: MockAnnouncement, activityTitle: string): { status: "queued" | "failed"; recipientCount: number; failedReason?: string | null } {
  const m = ensureManager(db);
  if ((m as { failNotices?: boolean }).failNotices) return { status: "failed", recipientCount: 0, failedReason: "Notifications could not be created; the announcement itself is published" };
  const people = [...new Set([
    ...m.registrations.filter((r) => r.activityId === activityId && (r.status === "confirmed" || r.status === "waitlisted")).map((r) => r.userId),
    ...m.follows.filter((f) => f.activityId === activityId).map((f) => f.userId),
  ])];
  for (const userId of people) {
    if (m.notices.some((n) => n.userId === userId && n.announcementId === a.announcementId)) continue;
    m.notices.push({ userId, activityId, announcementId: a.announcementId, type: "activity_announcement", message: `Thông báo mới từ hoạt động “${activityTitle}”: ${a.title}` });
  }
  return { status: "queued", recipientCount: people.length };
}

export const managerAnnouncementHandlers = [
  http.get(apiUrl("/manager/activities/:activityId/announcements"), guarded("listAnnouncements", async ({ request, params }, { db, user }: AuthContext) => {
    await delay();
    const s = scope(db, String(params.activityId), user.id, false);
    if (!s.ok) return s.response;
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
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const all = ensureManager(db).announcements.filter((a) => a.activityId === params.activityId).sort((x, y) => y.publishedAt.localeCompare(x.publishedAt) || Number(y.announcementId) - Number(x.announcementId));
    return ok({ items: all.slice((page - 1) * limit, page * limit).map(view), pagination: { page, limit, totalItems: all.length, totalPages: Math.max(1, Math.ceil(all.length / limit)) } });
  })),

  http.post(apiUrl("/manager/activities/:activityId/announcements"), guarded("publishAnnouncement", async ({ request, params }, { db, user }: AuthContext) => {
    await delay();
    const id = String(params.activityId);
    const s = scope(db, id, user.id, true);
    if (!s.ok) return s.response;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const errors: FieldError[] = [];
    for (const key of Object.keys(body)) if (key !== "title" && key !== "message" && key !== "bodyDoc") errors.push({ field: key, code: "INVALID_VALUE", message: `${key} cannot be set` });
    const rich = { ...body } as Record<string, unknown>;
    errors.push(...readRichField(rich, "message", "bodyDoc", { imageIds: new Set(inlineImageIdsOf(ensureManager(db), id)) }, false));
    const field = body.bodyDoc !== undefined ? "bodyDoc" : "message";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const message = typeof rich.message === "string" ? rich.message.trim() : "";
    if (title === "") errors.push({ field: "title", code: "REQUIRED", message: "Enter a title" });
    else if (title.length > 200) errors.push({ field: "title", code: "TOO_LONG", message: "Use at most 200 characters" });
    if (errors.some((e) => e.field === "bodyDoc" || e.field.startsWith("bodyDoc."))) {
      // the document was refused: the errors say why
    } else if (message === "") errors.push({ field, code: "REQUIRED", message: "Enter the message" });
    else if (message.length > 5000) errors.push({ field, code: "TOO_LONG", message: "Use at most 5000 characters" });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    if (s.status !== "published" && s.status !== "ongoing") return fail(409, "ACTIVITY_UNAVAILABLE", `A ${s.status} activity cannot get announcements; only published or ongoing activities can`);
    const m = ensureManager(db);
    m.seq += 1;
    const a: MockAnnouncement = { announcementId: String(m.announcements.length + 1), activityId: id, title, message, bodyDoc: (rich.bodyDoc as RichDoc | undefined) ?? textToDoc(message), publishedAt: new Date().toISOString(), authorId: user.id };
    m.announcements.push(a);
    recordChange(db, { actorId: user.id, activityId: id, announcementId: a.announcementId, action: "announcement.publish", reason: "Announcement published", after: { title } });
    const notifications = notify(db, id, a, s.title);
    writeDb(db);
    return ok({ announcement: view(a), notifications }, 201);
  })),

  http.post(apiUrl("/manager/activities/:activityId/announcements/:announcementId/notifications/retry"), guarded("publishAnnouncement", async ({ params }, { db, user }: AuthContext) => {
    await delay();
    const id = String(params.activityId);
    const s = scope(db, id, user.id, true);
    if (!s.ok) return s.response;
    const a = ensureManager(db).announcements.find((x) => x.activityId === id && x.announcementId === params.announcementId);
    if (!a) return fail(404, "NOT_FOUND", "This announcement does not exist");
    const out = notify(db, id, a, s.title);
    writeDb(db);
    return ok(out);
  })),
];
