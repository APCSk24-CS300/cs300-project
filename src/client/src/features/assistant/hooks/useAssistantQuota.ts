"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantService } from "@/features/assistant/services/assistant.service";
import type { AssistantQuota } from "@/features/assistant/types/assistant";

/**
 * The student's usage bars (`GET /ai/me/quota`). Loaded once the signed-in user is known, and again on `refresh`
 * (after each answer or refusal). A failed load keeps the last bars: the chat works without them.
 */
export function useAssistantQuota(service: AssistantService, userId: string | null): { quota: AssistantQuota | null; refresh: () => void } {
  const [quota, setQuota] = useState<AssistantQuota | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    if (!service.quota || userId === null) return;
    const ticket = ++latest.current;
    service.quota().then(
      (q) => { if (ticket === latest.current) setQuota(q); },
      () => { /* keep the last bars */ },
    );
  }, [service, userId, attempt]);

  const refresh = useCallback(() => setAttempt((n) => n + 1), []);
  return { quota, refresh };
}
