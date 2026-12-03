"use client";

import { useState } from "react";
import { AnnouncementsTab } from "@/features/manager-activities/components/AnnouncementsTab";
import { AttachmentsPanel } from "@/features/manager-activities/components/AttachmentsPanel";
import { HistoryTab } from "@/features/manager-activities/components/HistoryTab";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { useActivity } from "@/features/manager-activities/hooks/useManagerActivities";
import { ActivityForm } from "@/features/manager-activities/components/ActivityForm";
import { LifecycleControls } from "@/features/manager-activities/components/LifecycleControls";
import type { ActivityAttachment, VersionedActivity } from "@/features/manager-activities/types/manager-activities";

/** One activity: status and lifecycle moves above, the edit form below (UC-18 A2, A7). A newer copy replaces the old one after a save or a move. */
export function ActivityDetailView({ activityId }: { activityId: string }) {
  const resource = useActivity(activityId);
  const [override, setOverride] = useState<{ source: VersionedActivity; next: VersionedActivity } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"details" | "files" | "announcements" | "history">("details");
  const [files, setFiles] = useState<ActivityAttachment[]>();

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
      <div role="tablist" aria-label="Activity sections" className="flex gap-2 border-b border-divider">
        {(["details", "files", "announcements", "history"] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => setTab(id)}
            className={`-mb-px min-h-11 border-b-2 px-4 py-2 text-[0.9375rem] font-semibold transition-colors ${tab === id ? "border-primary text-primary" : "border-transparent text-text-muted hover:text-heading"}`}
          >
            {id === "details" ? "Details" : id === "files" ? "Files" : id === "announcements" ? "Announcements" : "History"}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panel-details" aria-labelledby="tab-details" hidden={tab !== "details"} className="animate-fade-in">
        <ActivityForm
          key={`${activity.activityId}-${version}`}
          activity={current}
          files={files}
          readOnly={!activity.canManage || closed}
          onSaved={(saved) => {
            apply(saved);
            const n = saved.activity.notifications;
            setNotice(n ? (n.status === "failed" ? "Saved. The change is stored, but the notices to participants could not be created." : `Saved. ${n.recipientCount} notices were queued.`) : "Saved.");
          }}
          onReload={resource.retry}
        />
      </div>
      <div role="tabpanel" id="panel-files" aria-labelledby="tab-files" hidden={tab !== "files"} className="animate-fade-in">
        {tab === "files" ? <AttachmentsPanel activityId={activity.activityId} canChange={activity.canManage && !closed} onFiles={setFiles} /> : null}
      </div>
      <div role="tabpanel" id="panel-announcements" aria-labelledby="tab-announcements" hidden={tab !== "announcements"} className="animate-fade-in">
        {tab === "announcements" ? <AnnouncementsTab activityId={activity.activityId} canPublish={activity.canManage && (activity.status === "published" || activity.status === "ongoing")} /> : null}
      </div>
      <div role="tabpanel" id="panel-history" aria-labelledby="tab-history" hidden={tab !== "history"} className="animate-fade-in">
        {tab === "history" ? <HistoryTab activityId={activity.activityId} /> : null}
      </div>
    </div>
  );
}
