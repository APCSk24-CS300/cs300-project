import { http } from "msw";
import { ensureManager, scopeOf } from "@/mocks/db/manager-activities";
import { withAuth, withFailureSwitch, type AuthContext } from "@/mocks/handlers/guards";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";

const NOT_FIELDS = ["actorScope", "actorOrganizationId", "actorOrganizationName", "owningOrganizationId", "owningOrganizationName", "activityId", "attachmentId"];
const text = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);

/** The change history of an activity (spec 007 D-100): readable by every manager whose scope holds the owning organization. */
export const managerHistoryHandlers = [
  http.get(
    apiUrl("/manager/activities/:activityId/history"),
    withFailureSwitch(
      "listManagerHistory",
      withAuth(
        async ({ request, params }, { db, user }: AuthContext) => {
          await delay();
          const id = String(params.activityId);
          const m = ensureManager(db);
          const activity = m.activities.find((a) => a.activityId === id);
          if (!activity || !scopeOf(m, user.id).organizationIds.includes(activity.organizationId)) return fail(404, "NOT_FOUND", "This activity does not exist");
          const q = new URL(request.url).searchParams;
          const errors: { field: string; code: string; message: string }[] = [];
          const num = (name: string, fallback: number, max: number) => {
            const raw = q.get(name);
            if (raw === null || raw === "") return fallback;
            const n = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
            if (!Number.isInteger(n) || n < 1 || n > max) {
              errors.push({ field: name, code: "INVALID_VALUE", message: `Use a whole number from 1 to ${max}` });
              return fallback;
            }
            return n;
          };
          const page = num("page", 1, 1_000_000);
          const limit = num("limit", 10, 100);
          if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
          const rows = (db.audit ?? [])
            .filter((r) => r.action !== "access_denied" && ((r.entityType === "Activity" && r.entityId === id) || (r.entityType === "ActivityAnnouncement" && (r.afterValues as Record<string, unknown> | null)?.activityId === id)))
            .sort((x, y) => y.occurredAt.localeCompare(x.occurredAt) || Number(y.id) - Number(x.id));
          const items = rows.slice((page - 1) * limit, page * limit).map((r) => {
            const before = (r.beforeValues ?? {}) as Record<string, unknown>;
            const after = (r.afterValues ?? {}) as Record<string, unknown>;
            const marker = (key: string) => after[key] ?? before[key];
            const scope = marker("actorScope");
            const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((f) => !NOT_FIELDS.includes(f));
            return {
              entryId: r.id, occurredAt: r.occurredAt, action: r.action, reason: r.reason,
              actorName: db.users.find((u) => u.id === r.actorId)?.fullName ?? null,
              actorOrganizationName: text(marker("actorOrganizationName")), owningOrganizationName: text(marker("owningOrganizationName")),
              actorScope: scope === "faculty" ? "faculty" : scope === "office" || scope === "office-override" ? "office" : null,
              changes: fields.map((field) => ({ field, before: before[field] ?? null, after: after[field] ?? null })).filter((c) => c.before !== null || c.after !== null),
            };
          });
          return ok({ items, pagination: { page, limit, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) } });
        },
        { requireRole: "manager" },
      ),
    ),
  ),
];
