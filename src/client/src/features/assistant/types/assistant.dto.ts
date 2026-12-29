/**
 * Wire shapes of `POST /ai/chat` (src/specs/003-ai-assistant-safety/contracts/ai-chat-api.md, phase 1
 * docs `ai-prompt.md`). The backend answers in its `ServiceResponse` envelope (API-GAP-HUB-01).
 */

/** One earlier turn, oldest first. `signature` is echoed back on assistant turns once the BE signs them. */
export type ChatTurnDTO = {
  role: "user" | "assistant";
  text: string;
  signature?: string;
  /** Assistant turns: the `activity_ids` of that reply, unchanged (they are part of its signature). */
  activity_ids?: string[];
};

/** How one confirmed registration went; sent back so the assistant can follow up. */
export type RegistrationActionResultDTO = {
  activity_id: string;
  title: string;
  outcome: "confirmed" | "pending_approval" | "waitlisted" | "failed";
  reason?: string;
};

export type ActionResultDTO = { kind: "registration"; results: RegistrationActionResultDTO[] };

/** Body of POST /ai/chat. */
export type ChatRequestDTO = {
  message: string;
  history?: ChatTurnDTO[];
  action_result?: ActionResultDTO;
};

/** One activity the answer names. Times are ISO 8601 UTC. */
export type ChatActivityDTO = {
  activity_id: string;
  title: string;
  category: string;
  organization: string;
  seats_left: number | null;
  registration_closes_at: string | null;
  starts_at: string | null;
  location: string | null;
  sessions?: { starts_at: string; ends_at: string }[];
  /** On a student's ranked search only: why it was picked. `text` is the English line; the app shows its own translation. */
  recommendation?:
    | { kind: "missing_points"; section: number; text: string }
    | { kind: "preference"; text: string }
    | { kind: "suggestion"; text: string };
  /** The section the student asked about has no linked activity: this card is an alternative that does not count toward it. */
  not_counting_toward_section?: string;
};

/** `payload.data` of a 200 answer. `signature` is not sent by the BE yet (contract R6). */
export type ChatReplyDTO = {
  reply: string;
  blocked: boolean;
  request_id?: string;
  signature?: string;
  /** The activities shown under the reply (proposal first, then cards), covered by `signature`. */
  activity_ids?: string[];
  activities?: ChatActivityDTO[];
  /** Registrations the assistant proposes; nothing is registered until the student confirms. */
  proposal?: { kind: "registration"; activities: ChatActivityDTO[] } | null;
  /** The question was blocked and saved for review (FR-032). */
  flagged?: boolean;
  /** The policy sections and handbook passages the answer is based on (FR-034), at most 6. */
  sources?: ChatSourceDTO[];
};

export type ChatSourceDTO =
  | { kind: "policy"; policy_key: string; section_key: string; label: string }
  | { kind: "handbook"; ref: string; label: string };

/** One usage bar of `GET /ai/me/quota`. `resets_at` is null for the 5-hour bar when no window is running. */
export type UsageBarDTO = { used: number; limit: number; resets_at: string | null };

/** `payload.data` of `GET /ai/me/quota`. */
export type QuotaDTO = {
  "5h": UsageBarDTO;
  week: UsageBarDTO;
  paused_until: string | null;
  enabled: boolean;
};

/** `payload.data` of a 429 that is not the per-minute limit. */
export type LimitRefusalDTO =
  | { reason: "paused"; resumes_at: string | null }
  | { reason: "quota"; bar: "5h" | "week"; limit: number; used: number; resets_at: string | null };
