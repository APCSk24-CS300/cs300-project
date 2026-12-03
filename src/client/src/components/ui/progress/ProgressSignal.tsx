"use client";

import { useEffect } from "react";
import { progressStore } from "@/components/ui/progress/progress-store";

/** Renders nothing; keeps the top progress bar running while it is mounted (loading screens, skeletons). */
export function ProgressSignal() {
  useEffect(() => progressStore.begin(), []);
  return null;
}
