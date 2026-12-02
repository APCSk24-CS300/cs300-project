import { unwrapServiceResponse, type ServiceResponseEnvelope } from "@/libs/api-client";
import { CHAT_LIMITS, type AssistantReply, type ChatMessage } from "@/features/assistant/types/assistant";
import type { ChatReplyDTO, ChatRequestDTO, ChatTurnDTO } from "@/features/assistant/types/assistant.dto";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Maps `payload.data` of a 200 answer; rejects anything malformed. */
export function mapChatReply(envelope: ServiceResponseEnvelope<unknown> | undefined): AssistantReply {
  const data = unwrapServiceResponse(envelope);
  if (!isRecord(data) || typeof data.reply !== "string" || typeof data.blocked !== "boolean") {
    throw new Error("The assistant response is invalid");
  }
  const dto = data as ChatReplyDTO;
  return {
    text: dto.reply,
    blocked: dto.blocked,
    requestId: typeof dto.request_id === "string" ? dto.request_id : null,
    signature: typeof dto.signature === "string" ? dto.signature : null,
  };
}

/**
 * The conversation as the BE expects it (the server keeps no chats, so every request carries it).
 * Refused exchanges are left out: the refusal adds nothing and the question was not in scope.
 * Only the newest turns that fit the BE limit are sent.
 */
export function toHistoryDTO(messages: readonly ChatMessage[]): ChatTurnDTO[] {
  const turns: ChatTurnDTO[] = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    const next = messages[i + 1];
    if (message.role === "user" && next?.role === "assistant" && next.blocked) {
      i++;
      continue;
    }
    if (message.role === "assistant") {
      if (message.blocked) continue;
      turns.push({ role: "assistant", text: message.text, ...(message.signature ? { signature: message.signature } : {}) });
    } else {
      turns.push({ role: "user", text: message.text });
    }
  }
  return turns
    .filter((t) => t.text.trim().length > 0 && t.text.length <= CHAT_LIMITS.maxMessageLength)
    .slice(-CHAT_LIMITS.maxHistoryTurns);
}

/** Body of POST /ai/chat. `history` is omitted on the first question. */
export function toChatRequestDTO(message: string, history: readonly ChatMessage[]): ChatRequestDTO {
  const turns = toHistoryDTO(history);
  return { message: message.trim(), ...(turns.length > 0 ? { history: turns } : {}) };
}
