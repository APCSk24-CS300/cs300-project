"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { assistantService, type AssistantService } from "@/features/assistant/services/assistant.service";
import { CHAT_LIMITS, type ChatMessage, type RegistrationOutcome } from "@/features/assistant/types/assistant";

export type ChatStatus = "empty" | "sending" | "error" | "success";

export interface AssistantChatState {
  /** empty: nothing asked yet; sending: waiting for the answer; error: the last question failed. */
  status: ChatStatus;
  messages: ChatMessage[];
  /** The question being answered (sending) or the one that failed (error). Not in `messages`. */
  pendingText: string | null;
  error: unknown;
  /**
   * Asks a question. Ignored while another one is in flight (the BE allows one at a time) or when blank.
   * `outcomes`: the results of registrations the student just confirmed, for the assistant to follow up on.
   */
  send: (text: string, outcomes?: readonly RegistrationOutcome[]) => void;
  /** Asks the failed question again. */
  retry: () => void;
  /** Starts a new conversation. */
  reset: () => void;
}

/**
 * The conversation of UC-06. It lives only in this hook: the server stores no chats
 * (design 7.1), so leaving the page ends the conversation.
 */
export function useAssistantChat(service: AssistantService = assistantService): AssistantChatState {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<{
    text: string;
    failed: boolean;
    error: unknown;
    outcomes?: readonly RegistrationOutcome[];
  } | null>(null);
  const nextId = useRef(0);
  const inFlight = useRef(false);
  /** Bumped by `reset` and unmount, so a late answer to an old conversation is dropped. */
  const generation = useRef(0);

  useEffect(() => {
    const current = generation;
    return () => {
      current.current++;
    };
  }, []);

  const send = useCallback(
    (raw: string, outcomes?: readonly RegistrationOutcome[]) => {
      const text = raw.trim();
      if (inFlight.current || text.length === 0 || text.length > CHAT_LIMITS.maxMessageLength) return;
      inFlight.current = true;
      const ticket = generation.current;
      setPending({ text, failed: false, error: null, outcomes });
      service
        .ask(text, messages, outcomes)
        .then((reply) => {
          if (ticket !== generation.current) return;
          const id = nextId.current;
          nextId.current += 2;
          setMessages((current) => [
            ...current,
            { id: `m${id}`, role: "user", text },
            { id: `m${id + 1}`, role: "assistant", text: reply.text, blocked: reply.blocked, signature: reply.signature,
              activities: reply.activities, ...(reply.proposal ? { proposal: reply.proposal } : {}) },
          ]);
          setPending(null);
        })
        .catch((error: unknown) => {
          if (ticket !== generation.current) return;
          setPending({ text, failed: true, error, outcomes });
        })
        .finally(() => {
          if (ticket === generation.current) inFlight.current = false;
        });
    },
    [service, messages],
  );

  const retry = useCallback(() => {
    if (pending?.failed) send(pending.text, pending.outcomes);
  }, [pending, send]);

  const reset = useCallback(() => {
    generation.current++;
    inFlight.current = false;
    setMessages([]);
    setPending(null);
  }, []);

  const status: ChatStatus = pending
    ? pending.failed
      ? "error"
      : "sending"
    : messages.length === 0
      ? "empty"
      : "success";

  return { status, messages, pendingText: pending?.text ?? null, error: pending?.error ?? null, send, retry, reset };
}
