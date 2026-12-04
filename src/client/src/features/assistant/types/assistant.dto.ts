/**
 * Wire shapes of `POST /ai/chat` (src/specs/003-ai-assistant-safety/contracts/ai-chat-api.md, phase 1
 * docs `ai-prompt.md`). The backend answers in its `ServiceResponse` envelope (API-GAP-HUB-01).
 */

/** One earlier turn, oldest first. `signature` is echoed back on assistant turns once the BE signs them. */
export type ChatTurnDTO = {
  role: "user" | "assistant";
  text: string;
  signature?: string;
};

/** Body of POST /ai/chat. */
export type ChatRequestDTO = {
  message: string;
  history?: ChatTurnDTO[];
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
};

/** `payload.data` of a 200 answer. `signature` is not sent by the BE yet (contract R6). */
export type ChatReplyDTO = {
  reply: string;
  blocked: boolean;
  request_id?: string;
  signature?: string;
  activities?: ChatActivityDTO[];
};
