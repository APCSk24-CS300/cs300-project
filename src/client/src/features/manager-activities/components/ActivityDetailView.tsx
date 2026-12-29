"use client";

import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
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
import { PublishDraft, type PublicationAction } from "./PublishDraft";
import { LifecycleControls } from "@/features/manager-activities/components/LifecycleControls";
import type { ActivityAttachment, VersionedActivity } from "@/features/manager-activities/types/manager-activities";

/** One activity: status and lifecycle moves above, the edit form below (UC-18 A2, A7). A newer copy replaces the old one after a save or a move. */
export function ActivityDetailView({ activityId }: { activityId: string }) {
  const t = useTranslations("managerActivities.detail");
  const tm = useMessage();
  const resource = useActivity(activityId);
  const [override, setOverride] = useState<{ source: VersionedActivity; next: VersionedActivity } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"details" | "files" | "announcements" | "history">("details");
  const [files, setFiles] = useState<ActivityAttachment[]>();
  const [prepared, setPrepared] = useState<PublicationAction | null>(null);
  const [blockedForm, setBlockedForm] = useState<{ key: string; blocked: boolean }>();
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const onFormBlocked = useCallback((key: string, blocked: boolean) => setBlockedForm({ key, blocked }), []);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;
  if (resource.status === "loading") return <LoadingState variant="page" label={t("loading")} />;
  if (resource.status === "error" || !resource.data) {
    if (isApiError(resource.error) && resource.error.status === 404) {
      return <EmptyState title={t("notFound")} description={t("notFoundDescription")} />;
    }
    return <ErrorState title={t("loadFailed")} description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />;
  }

  // After a change the page shows the saved copy until the next load replaces the one it was based on.
  const loaded = resource.data;
  const current = override && override.source === loaded ? override.next : loaded;
  const { activity, version } = current;
  const canPrepare = activity.canManage && activity.status === "draft" && activity.allowedTransitions.includes("published");
  const publicationAction = canPrepare && prepared?.id === activityId && prepared.version === version && blockedForm?.key === `${activityId}:${version}` && !blockedForm.blocked ? prepared.execute : undefined;
  const closed = activity.status === "completed" || activity.status === "cancelled";
  const apply = (next: VersionedActivity) => setOverride({ source: loaded, next });

  return (
    <div className="flex flex-col gap-6">
      <LifecycleControls
        activity={activity}
        version={version}
        canManage={activity.canManage}
        publicationAction={publicationAction}
        onBusyChange={setLifecycleBusy}
        onChanged={(next) => {
          apply(next);
          setNotice(null);
        }}
        onReload={resource.retry}
      />
      {notice ? (
        <p role="status" className="text-sm font-medium text-success">
          {tm(notice)}
        </p>
      ) : null}
      <div role="tablist" aria-label={t("sections")} className="flex gap-2 border-b border-divider">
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
            {t(id)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panel-details" aria-labelledby="tab-details" hidden={tab !== "details"} className="animate-fade-in">
        <ActivityForm
          key={`${activity.activityId}-${version}`}
          activity={current}
          files={files}
          onFormBlocked={onFormBlocked}
          lifecycleBusy={lifecycleBusy}
          scoringField={canPrepare ? context => <PublishDraft key={`${activityId}:${version}`} id={activityId} version={version} disabled={lifecycleBusy} onPrepared={setPrepared} {...context} /> : undefined}
          readOnly={!activity.canManage || closed}
          onSaved={(saved) => {
            apply(saved);
            const n = saved.activity.notifications;
            setNotice(n ? (n.status === "failed" ? msg("managerActivities.detail.savedNoNotices") : msg("managerActivities.detail.savedNotices", { count: String(n.recipientCount) })) : msg("managerActivities.detail.saved"));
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
