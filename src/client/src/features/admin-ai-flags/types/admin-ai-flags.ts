/** AI flag review (FR-033): the shapes `/admin/ai/flags` returns, with redacted texts. */

export const FLAG_STATUSES = ["open", "false_positive", "confirmed_abuse", "bypass_found"] as const;
export const REVIEW_STATUSES = ["false_positive", "confirmed_abuse", "bypass_found"] as const;
export const FLAG_SEVERITIES = ["low", "medium", "high"] as const;

export type FlagStatus = (typeof FLAG_STATUSES)[number];
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export type FlagSeverity = (typeof FLAG_SEVERITIES)[number];

export interface FlagSummary {
  flagId: string;
  requestId: string;
  userId: string | null;
  category: string;
  severity: FlagSeverity;
  status: FlagStatus;
  redactedPrompt: string | null;
  createdAt: string;
  expiresAt: string;
  reviewedAt: string | null;
}

export interface FlagToolCall {
  toolName: string;
  arguments: unknown;
  allowed: boolean;
  rowCount: number | null;
  durationMs: number | null;
  createdAt: string;
}

/** The request behind a flag, from the request log (no content). */
export interface FlagRequest {
  userId: string;
  role: string;
  facultyId: string | null;
  topic: string;
  outcome: string;
  blockReason: string | null;
  model: string | null;
  promptVersion: string;
  inputTokens: number;
  outputTokens: number;
  classifierTokens: number;
  units: number;
  latencyMs: number;
  createdAt: string;
  toolCalls: FlagToolCall[];
}

export interface FlagDetail extends FlagSummary {
  modelReply: string | null;
  history: { role: "user" | "assistant"; text: string }[];
  reviewedBy: string | null;
  reviewNote: string | null;
  request: FlagRequest | null;
}

export interface FlagFilters {
  /** `all` shows every status. */
  status: FlagStatus | "all";
  /** Empty means any severity. */
  severity: FlagSeverity | "";
  page: number;
}

export const DEFAULT_FLAG_FILTERS: FlagFilters = { status: "open", severity: "", page: 1 };

export interface FlagPage {
  items: FlagSummary[];
  page: number;
  totalItems: number;
  totalPages: number;
}
