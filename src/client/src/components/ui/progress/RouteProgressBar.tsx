"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { progressStore } from "@/components/ui/progress/progress-store";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/** The thin bar at the top of the window during navigation and page loads. Never takes focus or pointer events. */
export function RouteProgressBar() {
  const t = useTranslations("ui");
  const phase = useSyncExternalStore(progressStore.subscribe, progressStore.getPhase, progressStore.getServerPhase);
  const reducedMotion = useReducedMotion();

  if (phase === "idle" || (phase === "done" && reducedMotion)) return null;

  return (
    <div
      role="progressbar"
      aria-label={t("pageLoading")}
      data-phase={phase}
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-(--progress-height)"
    >
      <div aria-hidden="true" className="route-progress-bar h-full w-full bg-gradient-to-r from-primary via-primary-bright to-accent-gold" />
    </div>
  );
}
