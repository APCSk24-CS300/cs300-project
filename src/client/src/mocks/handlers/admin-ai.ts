import { http } from "msw";
import { pushAudit } from "@/mocks/db/admin";
import { updateDb } from "@/mocks/db/store";
import type { MockDb } from "@/mocks/db/types";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/** The defaults of db/ai_schema.sql, as typed values. */
export const DEFAULT_AI_SETTINGS: Record<string, unknown> = {
  "ai.enabled": true, "ai.monthly_budget_usd": 5, "ai.budget_alert_percent": 80,
  "ai.limit.5h.student": 200000, "ai.limit.week.student": 1000000, "ai.limit.5h.manager": 80000, "ai.limit.week.manager": 400000,
  "ai.limit.min_units": 500, "ai.limit.project_rpm": 8, "ai.limit.project_rpd": 200,
  "ai.model.chat": "gemini-2.5-flash", "ai.model.classifier": "gemini-2.5-flash-lite", "ai.model.embedding": "gemini-embedding-001",
  "ai.notice.version": "1",
};
const READ_ONLY = ["ai.budget_alert_sent_month", "ai.notice.version"];
const settingsOf = (db: MockDb) => ({ ...DEFAULT_AI_SETTINGS, ...(db.aiSettings ?? {}) });

/** A made-up fortnight of usage ending yesterday, so it stays inside the last 30 days: the mock keeps no request log. */
const DAYS = Array.from({ length: 14 }, (_, i) => ({
  key: new Date(Date.now() - (14 - i) * 86_400_000).toISOString().slice(0, 10), requests: [12, 18, 9, 22, 30, 14, 6, 11, 25, 28, 19, 8, 16, 21][i]!, costUsd: 0.01, blocked: i % 4 === 0 ? 1 : 0,
}));
const TOPICS = [
  { key: "training_points", requests: 120, costUsd: 0.1, blocked: 0 },
  { key: "activities", requests: 95, costUsd: 0.08, blocked: 0 },
  { key: "off_topic", requests: 14, costUsd: 0.01, blocked: 14 },
];
const OUTCOMES = [
  { key: "answered", requests: 215, costUsd: 0.19, blocked: 0 },
  { key: "refused_off_topic", requests: 10, costUsd: 0, blocked: 10 },
  { key: "blocked_input", requests: 4, costUsd: 0, blocked: 4 },
];

function validChange(key: string, value: unknown): boolean {
  if (key === "ai.enabled") return typeof value === "boolean";
  if (key === "ai.monthly_budget_usd") return typeof value === "number" && value >= 0;
  if (key === "ai.budget_alert_percent") return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 100;
  if (/^ai\.limit\.(5h|week)\.(student|manager|administrator)$/.test(key) || key === "ai.limit.min_units") return Number.isInteger(value) && (value as number) >= 0;
  if (key === "ai.limit.project_rpm" || key === "ai.limit.project_rpd") return Number.isInteger(value) && (value as number) >= 1;
  if (/^ai\.model\.(chat|classifier|embedding)$/.test(key)) return typeof value === "string" && /^[a-z0-9][a-z0-9.-]{0,63}$/.test(value);
  return false;
}

function quotaView(db: MockDb, userId: string) {
  const q = db.aiUserQuotas?.[userId];
  const settings = settingsOf(db);
  const usage = db.aiUsage?.[userId];
  return {
    userId, role: "student" as const, limit5h: q?.limit5h ?? null, limitWeek: q?.limitWeek ?? null, aiDisabled: q?.aiDisabled ?? false,
    cooldownUntil: null, reason: q?.reason ?? null, updatedBy: q ? "admin" : null, updatedAt: q?.updatedAt ?? null,
    bars: {
      "5h": { used: usage?.fiveHour ?? 0, limit: q?.limit5h ?? (settings["ai.limit.5h.student"] as number), resetsAt: usage?.fiveHourEndsAt ?? null },
      week: { used: usage?.week ?? 0, limit: q?.limitWeek ?? (settings["ai.limit.week.student"] as number), resetsAt: null },
    },
    pause: { paused: q?.aiDisabled ?? false, resumesAt: null },
  };
}

const guard = { requireRole: "administrator" as const };

/** /admin/ai: AI monitoring (specs/003 FR-025 to FR-027), the same rules as AdminAIService. */
export const adminAiHandlers = [
  http.get(apiUrl("/admin/ai/usage/summary"), withFailureSwitch("aiUsage", withAuth(async (_info, { db }) => {
    await delay();
    const settings = settingsOf(db);
    const requests = DAYS.reduce((s, d) => s + d.requests, 0);
    const budget = settings["ai.monthly_budget_usd"] as number;
    return ok({
      requests, uniqueUsers: 31, inputTokens: requests * 900, outputTokens: requests * 200, costUsd: 0.21, blocked: 4,
      byOutcome: Object.fromEntries(OUTCOMES.map((o) => [o.key, o.requests])), latencyMs: { p50: 2100, p95: 5400 },
      budgetUsd: budget, monthCostUsd: 0.21, budgetUsedPercent: budget > 0 ? Math.round((0.21 / budget) * 1000) / 10 : 0,
    });
  }, guard))),
  http.get(apiUrl("/admin/ai/usage/series"), withFailureSwitch("aiUsage", withAuth(async ({ request }) => {
    await delay();
    const groupBy = new URL(request.url).searchParams.get("groupBy") ?? "day";
    if (groupBy === "day") return ok(DAYS);
    if (groupBy === "topic") return ok(TOPICS);
    if (groupBy === "outcome") return ok(OUTCOMES);
    if (groupBy === "role") return ok([{ key: "student", requests: 229, costUsd: 0.2, blocked: 14 }]);
    return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "groupBy", code: "INVALID_VALUE", message: "Use day, topic, outcome or role" }]);
  }, guard))),
  http.get(apiUrl("/admin/ai/usage/top-users"), withFailureSwitch("aiUsage", withAuth(async () => {
    await delay();
    return ok([{ userId: "user-001", fullName: "Student One", requests: 42, blocked: 2, units: 52000 }]);
  }, guard))),
  http.get(apiUrl("/admin/ai/settings"), withFailureSwitch("aiSettings", withAuth(async (_info, { db }) => {
    await delay();
    return ok({ settings: settingsOf(db), editable: Object.keys(DEFAULT_AI_SETTINGS).filter((k) => !READ_ONLY.includes(k)), readOnly: READ_ONLY });
  }, guard))),
  http.put(apiUrl("/admin/ai/settings"), withFailureSwitch("aiSettings", withAuth(async ({ request }, { user }) => {
    await delay();
    const body = (await request.json().catch(() => null)) as { changes?: Record<string, unknown>; reason?: unknown } | null;
    const errors: { field: string; code: string; message: string }[] = [];
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (!reason) errors.push({ field: "reason", code: "REQUIRED", message: "Give a reason for the change" });
    const changes = body?.changes && typeof body.changes === "object" ? body.changes : {};
    if (Object.keys(changes).length === 0) errors.push({ field: "changes", code: "REQUIRED", message: "Give at least one setting to change" });
    for (const [key, value] of Object.entries(changes)) if (!validChange(key, value)) errors.push({ field: `changes.${key}`, code: "INVALID_VALUE", message: "Invalid value" });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    let settings: Record<string, unknown> = {};
    updateDb((db) => {
      const before = Object.fromEntries(Object.keys(changes).map((k) => [k, settingsOf(db)[k] ?? null]));
      db.aiSettings = { ...(db.aiSettings ?? {}), ...changes };
      pushAudit(db, { actorId: user.id, action: "ai.settings.update", entityType: "SystemSetting", entityId: "ai", reason, before, after: changes });
      settings = settingsOf(db);
    });
    return ok({ settings });
  }, guard))),
  http.get(apiUrl("/admin/ai/users/:userId/quota"), withFailureSwitch("aiSettings", withAuth(async ({ params }, { db }) => {
    await delay();
    const userId = String(params.userId);
    if (!db.users.some((u) => u.id === userId)) return fail(404, "NOT_FOUND", "This user does not exist");
    return ok(quotaView(db, userId));
  }, guard))),
  http.put(apiUrl("/admin/ai/users/:userId/quota"), withFailureSwitch("aiSettings", withAuth(async ({ params, request }, { db, user }) => {
    await delay();
    const userId = String(params.userId);
    if (!db.users.some((u) => u.id === userId)) return fail(404, "NOT_FOUND", "This user does not exist");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason) return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "reason", code: "REQUIRED", message: "Give a reason for the change" }]);
    let view = quotaView(db, userId);
    updateDb((next) => {
      const old = next.aiUserQuotas?.[userId] ?? { limit5h: null, limitWeek: null, aiDisabled: false, reason: null, updatedAt: null };
      const q = {
        limit5h: "limit5h" in body ? (body.limit5h as number | null) : old.limit5h,
        limitWeek: "limitWeek" in body ? (body.limitWeek as number | null) : old.limitWeek,
        aiDisabled: typeof body.aiDisabled === "boolean" ? body.aiDisabled : old.aiDisabled,
        reason, updatedAt: new Date().toISOString(),
      };
      next.aiUserQuotas = { ...(next.aiUserQuotas ?? {}), [userId]: q };
      pushAudit(next, { actorId: user.id, action: "ai.user_quota.update", entityType: "AiUserQuota", entityId: userId, reason, before: old, after: q });
      view = quotaView(next, userId);
    });
    return ok(view);
  }, guard))),
];
