import { http } from "msw";
import { pushAudit } from "@/mocks/db/admin";
import { attachmentLists, ensureManager, scopeOf, type MockActivity, type MockAttachment, type MockManager } from "@/mocks/db/manager-activities";
import { updateDb } from "@/mocks/db/store";
import type { MockDb } from "@/mocks/db/types";
import { withAuth, withFailureSwitch, type AuthContext } from "@/mocks/handlers/guards";
import { studentVisible } from "@/mocks/handlers/manager-activities";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { imageIdsIn } from "@/mocks/utils/rich-document";
import { apiUrl } from "@/mocks/utils/shape";

/**
 * Attachments of an activity in the mock (spec 007 D-050 to D-052, D-063, D-073, D-077, D-079): the same scope, type, size, cap, status and
 * in-use rules as the server, and the same student visibility rule. The bytes are kept in memory only (the mock database is stored as JSON in
 * localStorage, which cannot hold 10 MB files), so after a page reload the records stay but the bytes are gone and a download answers 404.
 */

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_INLINE = 20;
const TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const IMAGES = ["image/png", "image/jpeg", "image/webp"];
const EDITABLE = ["draft", "published", "ongoing"];

/** The bytes of every uploaded file by attachment id, for this page load. */
const FILE_BYTES = new Map<string, Blob>();
/** Test hook: puts bytes behind an attachment seeded straight into the mock database. */
export function setMockAttachmentBytes(attachmentId: string, blob: Blob): void {
  FILE_BYTES.set(attachmentId, blob);
}

const guarded = (resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch("manageAttachments", withAuth(resolver, { requireRole: "manager" }));

export function sniffMime(bytes: Uint8Array): string | null {
  const at = (sig: number[], from = 0) => bytes.length >= from + sig.length && sig.every((b, i) => bytes[from + i] === b);
  if (at([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

const view = (a: MockAttachment) => ({ attachmentId: a.attachmentId, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, isInline: a.isInline, createdAt: a.createdAt, uploadedByName: a.uploadedByName });
const live = (m: MockManager, activityId: string) => (m.attachments ?? []).filter((a) => a.activityId === activityId && !a.deleted);

type Scope = { ok: true; activity: MockActivity; office: boolean; linked: boolean } | { ok: false; response: Response };

function scope(db: MockDb, activityId: string, userId: string, write: boolean): Scope {
  const m = ensureManager(db);
  const a = m.activities.find((x) => x.activityId === activityId);
  const { organizationIds, office } = scopeOf(m, userId);
  if (!a || !organizationIds.includes(a.organizationId)) return { ok: false, response: fail(404, "NOT_FOUND", "This activity does not exist") };
  const linked = m.links.includes(`${userId}|${activityId}`);
  if (write && !linked && !office) return { ok: false, response: fail(403, "FORBIDDEN", "You do not have permission to perform this operation.") };
  return { ok: true, activity: a, office, linked };
}

function bytesResponse(a: MockAttachment): Response {
  const blob = FILE_BYTES.get(a.attachmentId);
  if (!blob) return fail(404, "NOT_FOUND", "This file does not exist");
  const ascii = a.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_");
  return new Response(blob, {
    status: 200,
    headers: {
      "Content-Type": a.mimeType, "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(a.fileName)}`,
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    },
  });
}

export const managerAttachmentHandlers = [
  http.get(apiUrl("/manager/activities/:activityId/attachments"), guarded(async ({ params }, { db, user }: AuthContext) => {
    await delay();
    const s = scope(db, String(params.activityId), user.id, false);
    if (!s.ok) return s.response;
    return ok(attachmentLists(ensureManager(db), s.activity.activityId));
  })),

  http.post(apiUrl("/manager/activities/:activityId/attachments"), guarded(async ({ request, params }, { db, user }: AuthContext) => {
    await delay();
    const id = String(params.activityId);
    const s = scope(db, id, user.id, true);
    if (!s.ok) return s.response;
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "file", code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the file as multipart/form-data" }]);
    }
    const file = form.get("file");
    if (!(file instanceof Blob) || !(file as File).name) return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "file", code: "REQUIRED", message: "Choose a file" }]);
    const inlineRaw = String(form.get("inline") ?? "").toLowerCase();
    if (inlineRaw !== "" && inlineRaw !== "true" && inlineRaw !== "false") return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "inline", code: "INVALID_TYPE", message: "Use true or false" }]);
    const inline = inlineRaw === "true";
    if (file.size > MAX_BYTES) return fail(413, "FILE_TOO_LARGE", "The file is over 10 MB");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const real = sniffMime(bytes);
    if (bytes.length === 0) return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "file", code: "REQUIRED", message: "The file is empty" }]);
    if (!real || (!TYPES.includes(file.type) && !file.type.startsWith("application/octet-stream"))) return fail(400, "UNSUPPORTED_FILE", "Upload a PDF, PNG, JPEG or WEBP file");
    if (file.type !== real && !file.type.startsWith("application/octet-stream")) return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "file", code: "TYPE_MISMATCH", message: "The file content is not what its type says" }]);
    if (inline && !IMAGES.includes(real)) return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "inline", code: "INVALID_VALUE", message: "An image inside the text must be PNG, JPEG or WEBP" }]);
    const fileName = (file as File).name.split(/[\\/]/).pop()!.trim();
    if (fileName === "" || fileName.length > 255) return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "file", code: "TOO_LONG", message: "Use a file name of at most 255 characters" }]);

    const result = updateDb((d) => {
      const m = ensureManager(d);
      const a = m.activities.find((x) => x.activityId === id)!;
      if (!EDITABLE.includes(a.status)) return { kind: "closed" as const, status: a.status };
      const rows = live(m, id);
      if (inline ? rows.filter((r) => r.isInline).length >= MAX_INLINE : rows.filter((r) => !r.isInline).length >= MAX_FILES) return { kind: "limit" as const, what: inline ? "inline images" : "files", max: inline ? MAX_INLINE : MAX_FILES };
      m.seq += 1;
      const row: MockAttachment = {
        attachmentId: String(m.seq), activityId: id, fileName, mimeType: real as MockAttachment["mimeType"], sizeBytes: bytes.length, isInline: inline,
        createdAt: new Date().toISOString(), uploadedBy: user.id, uploadedByName: user.fullName, deleted: false,
      };
      (m.attachments ??= []).push(row);
      pushAudit(d, { actorId: user.id, action: "activity.attachment_upload", entityType: "Activity", entityId: id, after: { attachmentId: row.attachmentId, fileName, mimeType: real, sizeBytes: bytes.length, isInline: inline, ...(!s.linked && s.office ? { actorScope: "office-override" } : {}) } });
      return { kind: "ok" as const, row };
    });
    if (result.kind === "closed") return fail(409, "INVALID_STATE", `A ${result.status} activity can no longer get new files`);
    if (result.kind === "limit") return fail(409, "ATTACHMENT_LIMIT", `An activity holds at most ${result.max} ${result.what}`);
    FILE_BYTES.set(result.row.attachmentId, new Blob([bytes], { type: result.row.mimeType }));
    return ok(view(result.row), 201);
  })),

  http.get(apiUrl("/manager/activities/:activityId/attachments/:attachmentId"), guarded(async ({ params }, { db, user }: AuthContext) => {
    await delay();
    const s = scope(db, String(params.activityId), user.id, false);
    if (!s.ok) return s.response;
    const row = live(ensureManager(db), s.activity.activityId).find((a) => a.attachmentId === String(params.attachmentId));
    return row ? bytesResponse(row) : fail(404, "NOT_FOUND", "This file does not exist");
  })),

  http.delete(apiUrl("/manager/activities/:activityId/attachments/:attachmentId"), guarded(async ({ params }, { db, user }: AuthContext) => {
    await delay();
    const id = String(params.activityId);
    const s = scope(db, id, user.id, true);
    if (!s.ok) return s.response;
    const result = updateDb((d) => {
      const m = ensureManager(d);
      const a = m.activities.find((x) => x.activityId === id)!;
      const row = live(m, id).find((r) => r.attachmentId === String(params.attachmentId));
      if (!row) return { kind: "not_found" as const };
      if (!EDITABLE.includes(a.status)) return { kind: "closed" as const, status: a.status };
      if (row.isInline) {
        if (["published", "ongoing", "completed"].includes(a.status) && imageIdsIn(a.descriptionDoc).includes(row.attachmentId)) return { kind: "in_use" as const, where: "the description of this activity" };
        const ann = m.announcements.find((x) => x.activityId === id && imageIdsIn(x.bodyDoc).includes(row.attachmentId));
        if (ann) return { kind: "in_use" as const, where: `the announcement "${ann.title}"` };
      }
      row.deleted = true;
      pushAudit(d, { actorId: user.id, action: "activity.attachment_delete", entityType: "Activity", entityId: id, before: { attachmentId: row.attachmentId, fileName: row.fileName, isInline: row.isInline, ...(!s.linked && s.office ? { actorScope: "office-override" } : {}) } });
      return { kind: "ok" as const };
    });
    if (result.kind === "not_found") return fail(404, "NOT_FOUND", "This file does not exist");
    if (result.kind === "closed") return fail(409, "INVALID_STATE", `A ${result.status} activity can no longer change its files`);
    if (result.kind === "in_use") return fail(409, "ATTACHMENT_IN_USE", `This image is used in ${result.where}; remove it from the text first`);
    return new Response(null, { status: 204 });
  })),

  // the student's download: the same visibility and eligibility rule as the activity read (D-052, D-073)
  http.get(apiUrl("/activities/:activityId/attachments/:attachmentId"), withFailureSwitch("manageAttachments", withAuth(async ({ params }, { db, user }: AuthContext) => {
    await delay();
    const m = ensureManager(db);
    const a = studentVisible(m, user, String(params.activityId));
    if (!a) return fail(404, "NOT_FOUND", "This file does not exist");
    const row = live(m, a.activityId).find((r) => r.attachmentId === String(params.attachmentId));
    return row ? bytesResponse(row) : fail(404, "NOT_FOUND", "This file does not exist");
  }))),
];
