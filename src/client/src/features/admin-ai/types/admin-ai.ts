/** AI administration (specs/003 FR-025 to FR-027): the shapes `/admin/ai` returns (camelCase admin envelope). */
export interface UsageSummary {
  requests: number;
  uniqueUsers: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  blocked: number;
  byOutcome: Record<string, number>;
  latencyMs: { p50: number | null; p95: number | null };
  budgetUsd: number;
  monthCostUsd: number;
  budgetUsedPercent: number;
}

export type SeriesGroup = "day" | "topic" | "outcome" | "role";
export interface SeriesPoint { key: string; requests: number; costUsd: number; blocked: number }
export interface TopUser { userId: string; fullName: string | null; requests: number; blocked: number; units: number }

export interface AiSettingsView {
  settings: Record<string, unknown>;
  editable: string[];
  readOnly: string[];
}

export interface UsageBar { used: number; limit: number; resetsAt: string | null }
export interface UserQuota {
  userId: string;
  role: "student" | "manager" | "administrator" | "unknown";
  limit5h: number | null;
  limitWeek: number | null;
  aiDisabled: boolean;
  cooldownUntil: string | null;
  reason: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  bars: { "5h": UsageBar; week: UsageBar };
  pause: { paused: boolean; resumesAt: string | null };
}

export interface UserQuotaChange {
  limit5h?: number | null;
  limitWeek?: number | null;
  aiDisabled?: boolean;
  clearCooldown?: boolean;
  reason: string;
}

/** The settings the form edits, with their kind. */
export const FORM_SETTINGS = [
  { key: "ai.enabled", kind: "boolean" },
  { key: "ai.monthly_budget_usd", kind: "decimal" },
  { key: "ai.budget_alert_percent", kind: "integer" },
  { key: "ai.limit.5h.student", kind: "integer" },
  { key: "ai.limit.week.student", kind: "integer" },
  { key: "ai.limit.5h.manager", kind: "integer" },
  { key: "ai.limit.week.manager", kind: "integer" },
  { key: "ai.limit.project_rpm", kind: "integer" },
  { key: "ai.limit.project_rpd", kind: "integer" },
] as const;
export type FormSettingKey = (typeof FORM_SETTINGS)[number]["key"];
