"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { assistantService, type AssistantService } from "@/features/assistant/services/assistant.service";
import { loadChat, saveChat } from "@/features/assistant/storage/chatStorage";
import { CHAT_LIMITS, type ChatMessage, type RegistrationOutcome } from "@/features/assistant/types/assistant";

export type ChatStatus = "empty" | "sending" | "error" | "success";

export interface AssistantChatState {
  /** empty: nothing asked yet; sending: waiting for the answer; error: the last question failed. */
  status: ChatStatus;
  messages: ChatMessage[];
  /** The question being answered (sending) or the one that failed (error). Not in `messages`. */
  pendingText: string | null;
  /** The registration results sent with the pending question: they were saved even if the question fails. */
  pendingOutcomes: readonly RegistrationOutcome[];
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
  /** Remembers what happened in an answer's checklist (registered, or "Not now"), so it shows again on return. */
  recordChecklist: (messageId: string, result: { outcomes?: RegistrationOutcome[]; dismissed?: boolean }) => void;
}

/**
 * The conversation of UC-06. The server stores no chats (design 7.1); with a `userId`, the conversation is
 * kept in this tab's sessionStorage so it survives leaving the page (for example to open an activity) and
 * coming back. It ends when the tab closes, on "New chat" and on sign-out.
 */
export function useAssistantChat(service: AssistantService = assistantService, userId: string | null = null): AssistantChatState {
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

  // Restore after mount (sessionStorage does not exist during server rendering), then save every change.
  const [restoredFor, setRestoredFor] = useState<string | null>(null);
  useEffect(() => {
    if (!userId || restoredFor === userId) return;
    const saved = loadChat(userId);
    nextId.current = saved.reduce((max, m) => Math.max(max, Number(m.id.slice(1)) + 1 || 0), nextId.current);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from browser storage
    setMessages((current) => (current.length === 0 ? saved : current));
    setRestoredFor(userId);
  }, [userId, restoredFor]);
  useEffect(() => {
    if (userId && restoredFor === userId) saveChat(userId, messages);
  }, [userId, restoredFor, messages]);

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
              ...(reply.shownActivityIds.length > 0 ? { shownActivityIds: reply.shownActivityIds } : {}),
              activities: reply.activities, ...(reply.proposal ? { proposal: reply.proposal } : {}),
              ...(reply.flagged ? { flagged: true } : {}), ...(reply.sources.length > 0 ? { sources: reply.sources } : {}) },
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

  const recordChecklist = useCallback(
    (messageId: string, result: { outcomes?: RegistrationOutcome[]; dismissed?: boolean }) => {
      setMessages((current) =>
        current.map((m) => (m.id === messageId && m.role === "assistant" ? { ...m, ...result } : m)),
      );
    },
    [],
  );

  const status: ChatStatus = pending
    ? pending.failed
      ? "error"
      : "sending"
    : messages.length === 0
      ? "empty"
      : "success";

  return { status, messages, pendingText: pending?.text ?? null, pendingOutcomes: pending?.outcomes ?? [], error: pending?.error ?? null,
    send, retry, reset, recordChecklist };
}
