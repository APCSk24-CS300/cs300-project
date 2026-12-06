import { api, type ServiceResponseEnvelope } from "@/libs/api-client";
import { mapChatReply, toChatRequestDTO } from "@/features/assistant/mappers/assistant.mapper";
import type { AssistantReply, ChatMessage, RegistrationOutcome } from "@/features/assistant/types/assistant";

/** UC-06 "Chat with AI Student Assistant". */
export interface AssistantService {
  /**
   * Asks one question; `history` is the conversation so far, oldest first. `outcomes` reports the
   * registrations the student just confirmed, so the assistant can follow up on them.
   */
  ask(message: string, history: readonly ChatMessage[], outcomes?: readonly RegistrationOutcome[]): Promise<AssistantReply>;
}

/**
 * Calls `POST /ai/chat` through the single API client. Mock mode: the MSW AI handler answers;
 * real mode: the backend, through the same-origin /api/backend forwarder.
 */
export class RealAssistantService implements AssistantService {
  async ask(message: string, history: readonly ChatMessage[], outcomes?: readonly RegistrationOutcome[]): Promise<AssistantReply> {
    const envelope = await api.post<ServiceResponseEnvelope<unknown>>("/ai/chat", toChatRequestDTO(message, history, outcomes));
    return mapChatReply(envelope);
  }
}

export const assistantService: AssistantService = new RealAssistantService();
