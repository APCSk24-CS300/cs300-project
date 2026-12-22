import { http } from "msw";
import { pushAudit } from "@/mocks/db/admin";
import { updateDb } from "@/mocks/db/store";
import type { MockAiFlag } from "@/mocks/db/types";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

const STATUSES = ["open", "false_positive", "confirmed_abuse", "bypass_found"];
const REVIEW_STATUSES = ["false_positive", "confirmed_abuse", "bypass_found"];
const SEVERITIES = ["low", "medium", "high"];
const FLAG_ID = /^[1-9][0-9]{0,17}$/;
const NOTE_MAX = 1000;

const summaryOf = (f: MockAiFlag) => ({
  flagId: f.flagId, requestId: f.requestId, userId: f.userId, category: f.category, severity: f.severity, status: f.status,
  redactedPrompt: f.redactedPrompt, createdAt: f.createdAt, expiresAt: f.expiresAt, reviewedAt: f.reviewedAt,
});
/** The mock keeps no request log, so `request` is always null here. */
const detailOf = (f: MockAiFlag) => ({ ...summaryOf(f), modelReply: f.modelReply, history: f.history, reviewedBy: f.reviewedBy, reviewNote: f.reviewNote, request: null });

/** /admin/ai/flags: the AI flag review queue (FR-033), the same rules as AdminAiFlagService. */
export const adminAiFlagHandlers = [
  http.get(
    apiUrl("/admin/ai/flags"),
    withFailureSwitch(
      "listAiFlags",
      withAuth(
        async ({ request }, { db }) => {
          await delay();
          const params = new URL(request.url).searchParams;
          const status = params.get("status") ?? "open";
          const severity = params.get("severity");
          const errors: { field: string; code?: string; message: string }[] = [];
          if (status !== "all" && !STATUSES.includes(status)) errors.push({ field: "status", code: "INVALID_VALUE", message: "Unknown status" });
          if (severity && !SEVERITIES.includes(severity)) errors.push({ field: "severity", code: "INVALID_VALUE", message: "Unknown severity" });
          if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
          const page = Math.max(1, Number(params.get("page")) || 1);
          const limit = Math.min(100, Math.max(1, Number(params.get("limit")) || 20));
          const rows = [...(db.aiFlags ?? [])]
            .filter((f) => (status === "all" || f.status === status) && (!severity || f.severity === severity))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || Number(b.flagId) - Number(a.flagId));
          return ok({
            items: rows.slice((page - 1) * limit, page * limit).map(summaryOf),
            pagination: { page, limit, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) },
          });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
  http.get(
    apiUrl("/admin/ai/flags/:flagId"),
    withFailureSwitch(
      "listAiFlags",
      withAuth(
        async ({ params }, { db }) => {
          await delay();
          const flag = FLAG_ID.test(String(params.flagId)) ? (db.aiFlags ?? []).find((f) => f.flagId === params.flagId) : undefined;
          return flag ? ok(detailOf(flag)) : fail(404, "NOT_FOUND", "This flag does not exist");
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
  http.patch(
    apiUrl("/admin/ai/flags/:flagId"),
    withFailureSwitch(
      "reviewAiFlag",
      withAuth(
        async ({ params, request }, { user }) => {
          await delay();
          const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
          const errors: { field: string; code?: string; message: string }[] = [];
          const status = typeof body?.status === "string" ? body.status : "";
          const note = typeof body?.note === "string" ? body.note.trim() : "";
          if (!REVIEW_STATUSES.includes(status)) errors.push({ field: "status", code: "INVALID_VALUE", message: "Use false_positive, confirmed_abuse or bypass_found" });
          if (!note) errors.push({ field: "note", code: "REQUIRED", message: "Write a note" });
          else if (note.length > NOTE_MAX) errors.push({ field: "note", code: "TOO_LONG", message: `At most ${NOTE_MAX} characters` });
          if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
          const id = String(params.flagId);
          type Outcome = { kind: "ok"; flag: MockAiFlag } | { kind: "missing" } | { kind: "reviewed"; status: string };
          const out = updateDb((db): Outcome => {
            const flag = FLAG_ID.test(id) ? (db.aiFlags ?? []).find((f) => f.flagId === id) : undefined;
            if (!flag) return { kind: "missing" };
            if (flag.status !== "open") return { kind: "reviewed", status: flag.status };
            flag.status = status as MockAiFlag["status"];
            flag.reviewedBy = user.id;
            flag.reviewedAt = new Date().toISOString();
            flag.reviewNote = note;
            pushAudit(db, { actorId: user.id, action: "ai.flag.review", entityType: "AiFlag", entityId: id, reason: note, before: { status: "open" }, after: { status, note } });
            return { kind: "ok", flag: { ...flag } };
          });
          if (out.kind === "missing") return fail(404, "NOT_FOUND", "This flag does not exist");
          if (out.kind === "reviewed") return fail(409, "INVALID_STATE", `This flag was already reviewed (${out.status})`);
          return ok(detailOf(out.flag));
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
];
