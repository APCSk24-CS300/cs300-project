"use client";

import { useRef, useState } from "react";
import { isApiError } from "@/libs/api-client";

/** Retain the same command and key when its transport outcome is unknown. */
export function useRequestCommand<T>() {
  const [busy,setBusy] = useState(false);
  const [retryable,setRetryable] = useState(false);
  const [error,setError] = useState<unknown>();
  const [result,setResult] = useState<T>();
  const active = useRef(false);
  const pending = useRef<(() => Promise<T>) | null>(null);

  async function execute() {
    if (active.current || !pending.current) return;
    active.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const value = await pending.current();
      pending.current = null;
      setRetryable(false);
      setResult(value);
      return value;
    } catch (cause) {
      const unknown = !isApiError(cause) || cause.status === 0 || cause.status >= 500;
      if (!unknown) pending.current = null;
      setRetryable(unknown);
      setError(cause);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  function run(command: (key: string) => Promise<T>) {
    if (pending.current) return;
    const key = crypto.randomUUID();
    pending.current = () => command(key);
    setResult(undefined);
    return execute();
  }

  return {busy,retryable,error,result,run,retry:execute};
}
