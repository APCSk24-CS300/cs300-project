/** One message on screen. Assistant messages keep what the BE needs to accept them back as history. */
export type ChatMessage =
  | { id: string; role: "user"; text: string }
  | {
      id: string;
      role: "assistant";
      text: string;
      /** The safety filter refused the question; `text` is the fixed refusal. */
      blocked: boolean;
      signature: string | null;
      /** The BE's `activity_ids` for this answer (signed with it): sent back so "the first one" can be resolved. */
      shownActivityIds?: string[];
      /** Activities the answer names, shown in the checklist under it. */
      activities?: AssistantActivity[];
      /** Registrations proposed for the student to confirm (UC-10 through the assistant); they start ticked. */
      proposal?: AssistantActivity[];
      /** What happened when the student registered from this answer's checklist, kept so it shows again later. */
      outcomes?: RegistrationOutcome[];
      /** The student closed this answer's proposal with "Not now". */
      dismissed?: boolean;
      /** The question was blocked and saved for review. */
      flagged?: boolean;
      /** What the answer is based on, listed under it. */
      sources?: AssistantSource[];
    };

/** A policy section or handbook passage an answer is based on (FR-034). */
export type AssistantSource =
  | { kind: "policy"; sectionKey: string; label: string }
  | { kind: "handbook"; ref: string; label: string };

/** One usage bar (FR-015 to FR-018). `resetsAt` is null for the 5-hour bar when no window is running. */
export interface UsageBar {
  used: number;
  limit: number;
  resetsAt: Date | null;
}

export interface AssistantQuota {
  fiveHour: UsageBar;
  week: UsageBar;
  pausedUntil: Date | null;
  enabled: boolean;
}

/** Why a question was refused with 429 other than the per-minute limit. */
export type AssistantLimit =
  | { kind: "paused"; resumesAt: Date | null }
  | { kind: "quota"; bar: "5h" | "week"; resetsAt: Date | null };

/** An activity named in an answer. Comes from the BE's lookup rows, never from the model's text. */
export interface AssistantActivity {
  id: string;
  title: string;
  category: string;
  organization: string;
  seatsLeft: number | null;
  registrationClosesAt: Date | null;
  startsAt: Date | null;
  location: string | null;
  /** Every session, so the checklist can stop the student ticking two activities that overlap. */
  sessions: { startsAt: Date; endsAt: Date }[];
  /** Set when the assistant recommended it: shown as a small "Based on your ..." line under the title. */
  recommendation?: ActivityRecommendation;
  /** Set by the BE when the section the student asked about has no activity: "Does not count toward Section 2". */
  notCountingTowardSection?: string;
}

/** Why the assistant recommended an activity: missing points in a score section (1 to 6), an interest, or something new. */
export type ActivityRecommendation =
  | { kind: "missing_points"; section: number }
  | { kind: "preference" }
  | { kind: "suggestion" };

/** The assistant's answer to one question. */
export interface AssistantReply {
  text: string;
  blocked: boolean;
  requestId: string | null;
  signature: string | null;
  /** Activities shown under the answer, in order, as the BE signed them; empty when none. */
  shownActivityIds: string[];
  activities: AssistantActivity[];
  proposal: AssistantActivity[] | null;
  flagged: boolean;
  sources: AssistantSource[];
}

/** What happened to one confirmed registration, sent with the next question. */
export interface RegistrationOutcome {
  activityId: string;
  title: string;
  outcome: "confirmed" | "pending_approval" | "waitlisted" | "failed";
  reason?: string;
}

/** Limits enforced by the BE (`validatePromptRequest`); the client stays inside them. */
export const CHAT_LIMITS = {
  maxMessageLength: 2000,
  maxHistoryTurns: 20,
} as const;
