"use client";

import { useSyncExternalStore } from "react";
import { DEFAULTS } from "../preferences";
import { getPreferences, isStorageWorking, subscribePreferences } from "../store";

const noSubscription = () => () => {};

/**
 * The settings of this browser. `ready` is false while rendering on the server and during
 * hydration, so a control never shows a value other than the stored one.
 */
export function usePreferences() {
  const ready = useSyncExternalStore(noSubscription, () => true, () => false);
  const preferences = useSyncExternalStore(subscribePreferences, getPreferences, () => DEFAULTS);
  const storageWorking = useSyncExternalStore(subscribePreferences, isStorageWorking, () => true);
  return { ready, preferences, storageWorking };
}
