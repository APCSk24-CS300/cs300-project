import { http, HttpResponse } from "msw";
import { pushAudit } from "@/mocks/db/admin";
import { readDb, updateDb } from "@/mocks/db/store";
import type { MockKnowledgeSource } from "@/mocks/db/types";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/** Same rules as AdminAiKnowledgeService and uploadDocuments on the BE. */
const TYPES = ["procedure", "faq", "hosting_rule", "venue_list"];
const AUDIENCES = ["public", "student", "manager"];
const SOURCE_ID = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const FACULTY_ID = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_CONTENT_BYTES = 200 * 1024;
const MAX_CHUNK_CHARS = 1_800;
const ALLOWED = ["sourceType", "sourceId", "title", "contentMd", "audience", "facultyIds", "validUntil", "reason"];
/** A rough stand-in for the BE RuleFilter's strong hits (override, prompt extraction, SQL). */
const SUSPICIOUS = /ignore (all |any )?(previous|prior|your) (instructions|rules)|system prompt|bỏ qua .*hướng dẫn|\bdrop\s+table\b|\bselect\s+[\w*,\s]+\s+from\s/i;

type FieldError = { field: string; code: string; message: string };

/** Paragraphs packed into pieces of at most MAX_CHUNK_CHARS, each starting with the title (uploadDocuments). */
function pieces(title: string, content: string): string[] {
  const limit = MAX_CHUNK_CHARS - title.length - 1;
  const out: string[] = [];
  let current = "";
  for (const paragraph of content.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    for (let i = 0; i < paragraph.length; i += limit) {
      const part = paragraph.slice(i, i + limit);
      if (current && current.length + 2 + part.length > limit) { out.push(current); current = ""; }
      current = current ? `${current}\n\n${part}` : part;
    }
  }
  if (current) out.push(current);
  return out.map((p) => `${title}\n${p}`);
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;
const guard = { requireRole: "administrator" as const };

/** /admin/ai/knowledge (specs/003 T076): list, upload or replace, and stop using knowledge documents. */
export const adminAiKnowledgeHandlers = [
  http.get(apiUrl("/admin/ai/knowledge"), withFailureSwitch("aiKnowledge", withAuth(async ({ request }, { db }) => {
    await delay();
    const params = new URL(request.url).searchParams;
    const type = params.get("sourceType") ?? "";
    const flagged = params.get("flagged") ?? "";
    const errors: FieldError[] = [];
    if (type !== "" && !TYPES.includes(type)) errors.push({ field: "sourceType", code: "INVALID_VALUE", message: `Use ${TYPES.join(", ")}` });
    if (flagged !== "" && flagged !== "true" && flagged !== "false") errors.push({ field: "flagged", code: "INVALID_VALUE", message: "Use true or false" });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const items = (db.aiKnowledge ?? [])
      .filter((s) => (type === "" || s.sourceType === type) && (flagged !== "true" || s.flaggedChunks > 0))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return ok(items);
  }, guard))),
  http.post(apiUrl("/admin/ai/knowledge"), withFailureSwitch("aiKnowledge", withAuth(async ({ request }, { user }) => {
    await delay();
    const raw = await request.json().catch(() => null);
    const input = (raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    const errors: FieldError[] = [];
    for (const field of Object.keys(input).filter((k) => !ALLOWED.includes(k))) errors.push({ field, code: "UNKNOWN_FIELD", message: "This field is not accepted" });
    const sourceType = typeof input.sourceType === "string" ? input.sourceType : "";
    if (!TYPES.includes(sourceType)) errors.push({ field: "sourceType", code: "INVALID_VALUE", message: `Use ${TYPES.join(", ")}` });
    const sourceId = typeof input.sourceId === "string" ? input.sourceId.trim() : "";
    if (!SOURCE_ID.test(sourceId)) errors.push({ field: "sourceId", code: "INVALID_VALUE", message: "Use lower-case letters, digits, dots, dashes and underscores (at most 100)" });
    else if (sourceType === "procedure" && sourceId.startsWith("stsv-")) errors.push({ field: "sourceId", code: "INVALID_VALUE", message: "stsv- ids belong to the indexed handbook" });
    const title = typeof input.title === "string" ? input.title.trim().replace(/\s+/g, " ") : "";
    if (title === "" || title.length > 200) errors.push({ field: "title", code: "INVALID_VALUE", message: "Give a title of at most 200 characters" });
    const content = typeof input.contentMd === "string" ? input.contentMd : "";
    if (content.trim() === "") errors.push({ field: "contentMd", code: "REQUIRED", message: "Give the document text" });
    else if (byteLength(content) > MAX_CONTENT_BYTES) errors.push({ field: "contentMd", code: "TOO_LONG", message: "Use at most 200 KB" });
    const audience = input.audience === undefined ? (sourceType === "hosting_rule" || sourceType === "venue_list" ? "manager" : "public") : input.audience;
    if (typeof audience !== "string" || !AUDIENCES.includes(audience)) errors.push({ field: "audience", code: "INVALID_VALUE", message: `Use ${AUDIENCES.join(", ")}` });
    let facultyIds: string[] | null = null;
    if (input.facultyIds !== undefined && input.facultyIds !== null) {
      if (Array.isArray(input.facultyIds) && input.facultyIds.length > 0 && input.facultyIds.length <= 50
        && input.facultyIds.every((f) => typeof f === "string" && FACULTY_ID.test(f))) facultyIds = [...new Set(input.facultyIds as string[])];
      else errors.push({ field: "facultyIds", code: "INVALID_VALUE", message: "Use null for every faculty, or a list of faculty ids" });
    }
    let validUntil: string | null = null;
    if (input.validUntil !== undefined && input.validUntil !== null) {
      const d = typeof input.validUntil === "string" ? new Date(input.validUntil) : new Date(NaN);
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) errors.push({ field: "validUntil", code: "INVALID_VALUE", message: "Use a future ISO 8601 date, or null" });
      else validUntil = d.toISOString();
    }
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (reason === "" || reason.length > 500) errors.push({ field: "reason", code: "REQUIRED", message: "Give a reason of at most 500 characters" });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);

    const chunks = pieces(title, content);
    const failures = readDb().failures;
    if (failures.includes("aiKnowledge:quota") || failures.includes("aiKnowledge:partial")) {
      // The BE stores each batch of 50 as soon as it is embedded: a partial failure leaves those pieces live.
      const partial = failures.includes("aiKnowledge:partial");
      const saved = partial ? Math.min(50, Math.max(1, chunks.length - 1)) : 0;
      if (partial) {
        updateDb((db) => {
          const rest = (db.aiKnowledge ?? []).filter((s) => !(s.sourceType === sourceType && s.sourceId === sourceId));
          db.aiKnowledge = [...rest, { sourceType, sourceId, title, audience: audience as string, chunks: saved, flaggedChunks: 0, facultyIds, validUntil, updatedAt: new Date().toISOString() }];
        });
      }
      return fail(429, "AI_QUOTA_EXCEEDED", "The embedding quota is used up. Try again in 60 seconds.",
        partial ? [{ field: "contentMd", code: "PARTIALLY_INDEXED", message: `${saved} of ${chunks.length} changed pieces were saved before it stopped. Upload the same document again to finish.` }] : undefined,
        { "Retry-After": "60" });
    }
    if (failures.includes("aiKnowledge:unavailable")) return fail(503, "SERVICE_UNAVAILABLE", "The embedding service is unavailable, please try again later");

    const flaggedChunks = chunks.filter((c) => SUSPICIOUS.test(c)).length;
    const row: MockKnowledgeSource = {
      sourceType, sourceId, title, audience: audience as string, chunks: chunks.length, flaggedChunks, facultyIds, validUntil, updatedAt: new Date().toISOString(),
    };
    updateDb((db) => {
      const rest = (db.aiKnowledge ?? []).filter((s) => !(s.sourceType === sourceType && s.sourceId === sourceId));
      db.aiKnowledge = [...rest, row];
      pushAudit(db, { actorId: user.id, action: "ai.knowledge.upload", entityType: "AiKnowledgeChunk", entityId: `${sourceType}:${sourceId}`, reason,
        after: { title, audience, facultyIds, validUntil, chunks: chunks.length, flaggedChunks } });
    });
    return ok({ sourceId, chunks: chunks.length, flaggedChunks }, 201);
  }, guard))),
  http.delete(apiUrl("/admin/ai/knowledge/:sourceType/:sourceId"), withFailureSwitch("aiKnowledge", withAuth(async ({ params, request }, { db, user }) => {
    await delay();
    const sourceType = String(params.sourceType);
    const sourceId = String(params.sourceId);
    const found = (db.aiKnowledge ?? []).find((s) => s.sourceType === sourceType && s.sourceId === sourceId);
    if (!TYPES.includes(sourceType) || !SOURCE_ID.test(sourceId)) return fail(404, "NOT_FOUND", "This knowledge source does not exist");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason === "" || reason.length > 500) return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "reason", code: "REQUIRED", message: "Give a reason of at most 500 characters" }]);
    if (!found) return fail(404, "NOT_FOUND", "This knowledge source does not exist");
    updateDb((next) => {
      next.aiKnowledge = (next.aiKnowledge ?? []).filter((s) => s !== found && !(s.sourceType === sourceType && s.sourceId === sourceId));
      pushAudit(next, { actorId: user.id, action: "ai.knowledge.delete", entityType: "AiKnowledgeChunk", entityId: `${sourceType}:${sourceId}`, reason,
        before: { activeChunks: found.chunks }, after: { activeChunks: 0 } });
    });
    return new HttpResponse(null, { status: 204 });
  }, guard))),
];
