"use client";

import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { useActivity } from "@/features/manager-activities/hooks/useManagerActivities";
import { ActivityForm } from "@/features/manager-activities/components/ActivityForm";
import { LifecycleControls } from "@/features/manager-activities/components/LifecycleControls";
import type { VersionedActivity } from "@/features/manager-activities/types/manager-activities";

/** One activity: status and lifecycle moves above, the edit form below (UC-18 A2, A7). A newer copy replaces the old one after a save or a move. */
export function ActivityDetailView({ activityId }: { activityId: string }) {
  const resource = useActivity(activityId);
  const [override, setOverride] = useState<{ source: VersionedActivity; next: VersionedActivity } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;
  if (resource.status === "loading") return <LoadingState variant="page" label="Loading the activity" />;
  if (resource.status === "error" || !resource.data) {
    if (isApiError(resource.error) && resource.error.status === 404) {
      return <EmptyState title="Activity not found" description="It may not exist, or it belongs to another organization." />;
    }
    return <ErrorState title="The activity could not be loaded" description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />;
  }

  // After a change the page shows the saved copy until the next load replaces the one it was based on.
  const loaded = resource.data;
  const current = override && override.source === loaded ? override.next : loaded;
  const { activity, version } = current;
  const closed = activity.status === "completed" || activity.status === "cancelled";
  const apply = (next: VersionedActivity) => setOverride({ source: loaded, next });

  return (
    <div className="flex flex-col gap-6">
      <LifecycleControls
        activity={activity}
        version={version}
        canManage={activity.canManage}
        onChanged={(next) => {
          apply(next);
          setNotice(null);
        }}
        onReload={resource.retry}
      />
      {notice ? (
        <p role="status" className="text-sm font-medium text-success">
          {notice}
        </p>
      ) : null}
      <ActivityForm
        key={`${activity.activityId}-${version}`}
        activity={current}
        readOnly={!activity.canManage || closed}
        onSaved={(saved) => {
          apply(saved);
          const n = saved.activity.notifications;
          setNotice(n ? (n.status === "failed" ? "Saved. The change is stored, but the notices to participants could not be created." : `Saved. ${n.recipientCount} notices were queued.`) : "Saved.");
        }}
        onReload={resource.retry}
      />
    </div>
  );
}
