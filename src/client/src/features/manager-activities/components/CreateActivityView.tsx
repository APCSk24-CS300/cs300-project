"use client";

import { useRouter } from "next/navigation";
import { ActivityForm } from "@/features/manager-activities/components/ActivityForm";

/** The create page body: after the draft is saved the manager lands on its page. */
export function CreateActivityView() {
  const router = useRouter();
  return <ActivityForm onSaved={(saved) => router.push(`/manager/activities/${encodeURIComponent(saved.activity.activityId)}`)} />;
}
