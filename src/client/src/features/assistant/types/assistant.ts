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
      /** Activities the answer names, shown as cards with View and Register. */
      activities?: AssistantActivity[];
      /** Registrations proposed for the student to confirm (UC-10 through the assistant). */
      proposal?: AssistantActivity[];
    };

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
}

/** The assistant's answer to one question. */
export interface AssistantReply {
  text: string;
  blocked: boolean;
  requestId: string | null;
  signature: string | null;
  activities: AssistantActivity[];
  proposal: AssistantActivity[] | null;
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
