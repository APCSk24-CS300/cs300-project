import { http } from "msw";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** GET /admin/audit-logs: read-only, newest first, the same filters and validation as the server. */
export const adminAuditHandlers = [
  http.get(
    apiUrl("/admin/audit-logs"),
    withFailureSwitch(
      "listAuditLogs",
      withAuth(
        async ({ request }, { db }) => {
          await delay();
          const params = new URL(request.url).searchParams;
          const errors: { field: string; code?: string; message: string }[] = [];
          const from = params.get("from") ?? "";
          const to = params.get("to") ?? "";
          if (from && !DATE.test(from)) errors.push({ field: "from", code: "INVALID_FORMAT", message: "Use YYYY-MM-DD" });
          if (to && !DATE.test(to)) errors.push({ field: "to", code: "INVALID_FORMAT", message: "Use YYYY-MM-DD" });
          if (from && to && DATE.test(from) && DATE.test(to) && to < from) {
            errors.push({ field: "to", code: "INVALID_RANGE", message: "The end date must not be before the start date" });
          }
          if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
          const page = Math.max(1, Number(params.get("page")) || 1);
          const limit = Math.min(100, Math.max(1, Number(params.get("limit")) || 10));
          const actorId = params.get("actorId");
          const action = params.get("action");
          const entityType = params.get("entityType");
          const entityId = params.get("entityId");
          const rows = [...(db.audit ?? [])]
            .filter(
              (e) =>
                (!actorId || e.actorId === actorId) &&
                (!action || e.action === action) &&
                (!entityType || e.entityType === entityType) &&
                (!entityId || e.entityId === entityId) &&
                (!from || e.occurredAt.slice(0, 10) >= from) &&
                (!to || e.occurredAt.slice(0, 10) <= to),
            )
            .reverse();
          const items = rows.slice((page - 1) * limit, page * limit).map((e) => ({
            id: e.id,
            occurredAt: e.occurredAt,
            actor: { id: e.actorId, fullName: db.users.find((u) => u.id === e.actorId)?.fullName ?? e.actorId },
            action: e.action,
            entityType: e.entityType,
            entityId: e.entityId,
            reason: e.reason,
            beforeValues: e.beforeValues,
            afterValues: e.afterValues,
          }));
          return ok({
            items,
            pagination: { page, limit, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) },
          });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
];
