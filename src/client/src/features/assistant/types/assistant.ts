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
    };

/** The assistant's answer to one question. */
export interface AssistantReply {
  text: string;
  blocked: boolean;
  requestId: string | null;
  signature: string | null;
}

/** Limits enforced by the BE (`validatePromptRequest`); the client stays inside them. */
export const CHAT_LIMITS = {
  maxMessageLength: 2000,
  maxHistoryTurns: 20,
} as const;
