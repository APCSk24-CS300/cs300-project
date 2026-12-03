"use client";

import { useSyncExternalStore } from "react";
import { subscribePreferences } from "@/features/settings/store";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const stop = subscribePreferences(onChange);
  const media = window.matchMedia?.(QUERY);
  media?.addEventListener?.("change", onChange);
  return () => {
    stop();
    media?.removeEventListener?.("change", onChange);
  };
}

/** True when less motion was asked for, by the system or on the Settings page. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return document.documentElement.dataset.motion === "reduce" || Boolean(window.matchMedia?.(QUERY).matches);
}

/** For motion driven from JavaScript; CSS motion uses the style sheet. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
