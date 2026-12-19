"use client";

import { useLinkStatus } from "next/link";
import { ProgressSignal } from "@/components/ui/progress/ProgressSignal";

/** Place inside a <Link>: shows the top progress bar while that navigation is pending. */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <ProgressSignal /> : null;
}
