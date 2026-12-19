"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CloseSmallIcon } from "@/components/icons/NotificationIcons";

export const ACTION_TOAST_MS = 4000;

/**
 * A short confirmation of what the user just did, floating at the bottom of the screen. It closes by
 * itself, and waits while hovered or focused. The live region stays mounted so the text is announced.
 */
export function ActionToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const t = useTranslations("notifications.toast");
  const [paused, setPaused] = useState(false);
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    if (!message || paused) return;
    const timer = window.setTimeout(() => dismiss.current(), ACTION_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [message, paused]);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
      {message ? (
        <div
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          className="pointer-events-auto flex max-w-md animate-pop-in items-center gap-2 rounded-pill bg-heading py-1.5 pr-1.5 pl-5 text-sm font-semibold text-surface shadow-lg motion-reduce:animate-none"
        >
          <span className="min-w-0">{message}</span>
          <button type="button" onClick={onDismiss} aria-label={t("dismiss")} className="flex size-9 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-focus-ring">
            <CloseSmallIcon className="size-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
