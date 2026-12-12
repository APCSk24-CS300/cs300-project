"use client";

import { useCallback, useRef, useState } from "react";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { AccountDetails } from "@/features/admin-users/types/admin-users";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/** One account with its permissions and `version` (UC-29 step 2). */
export function useAccount(userId: string) {
  return useAsyncResource<AccountDetails>(() => adminUsersService.getUser(userId), [userId]);
}

/**
 * Runs one account change at a time (spec FR-033: pending state, no double submit). Resolves with the result,
 * or null when the call failed (the error is kept in `error`) or another change is still running.
 */
export function useAccountMutation() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | null> => {
    if (inFlight.current) return null;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      return await work();
    } catch (cause) {
      setError(cause);
      return null;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);
  return { run, pending, error, clearError };
}
