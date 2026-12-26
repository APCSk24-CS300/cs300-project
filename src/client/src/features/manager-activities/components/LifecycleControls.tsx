"use client";

import { msg } from "@/i18n/message";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { managerActivityService } from "@/features/manager-activities/services/manager-activity.service";
import { type ManagerActivity, type VersionedActivity } from "@/features/manager-activities/types/manager-activities";

type Props = {
  activity: ManagerActivity;
  version: number;
  /** The manager is linked to this activity (ActivityManage); the server checks it again on every call. */
  canManage: boolean;
  onChanged: (next: VersionedActivity) => void;
  onReload: () => void;
  publicationAction?: () => Promise<VersionedActivity>;
  onBusyChange?: (busy: boolean) => void;
};

type Problem = { kind: "error" | "warning"; text: string; reasons?: string[]; reload?: boolean } | null;

/**
 * Publish and the lifecycle moves of UC-18 (step 6, A5 to A7): Draft to Published to Ongoing to Completed, or Cancelled. The buttons
 * shown are the moves the server listed in `allowedTransitions`; publication awaits explicit scoring selection.
 */
export function LifecycleControls({ activity, version, canManage, onChanged, onReload, publicationAction, onBusyChange }: Props) {
  const t = useTranslations("managerActivities.lifecycle");
  const [pending, setPending] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const tm = useMessage();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const allowed = new Set<string>(activity.allowedTransitions);

  async function run(label: string, action: () => Promise<VersionedActivity>, success: string) {
    if (pending) return;
    setPending(label);
    onBusyChange?.(true);
    setProblem(null);
    setDone(null);
    try {
      const next = await action();
      setDone(success);
      onChanged(next);
    } catch (error) {
      if (!isApiError(error)) setProblem({ kind: "error", text: toUserMessage(error, "load") });
      else if (error.code === "NOT_PUBLISHABLE") setProblem({ kind: "error", text: msg("managerActivities.lifecycle.notPublishable"), reasons: error.details.map((d) => d.message) });
      else if (error.code === "PRECONDITION_FAILED") setProblem({ kind: "warning", text: msg("managerActivities.lifecycle.conflict"), reload: true });
      else if (error.code === "INVALID_TRANSITION") setProblem({ kind: "error", text: error.message });
      else setProblem({ kind: "error", text: error.message || toUserMessage(error, "load") });
    } finally {
      setPending(null);
      onBusyChange?.(false);
    }
  }

  const id = activity.activityId;
  return (
    <div className="flex flex-col gap-3">
      <SurfaceCard className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <StatusBadge status={activity.status} />
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2.5">
            {allowed.has("published") ? (
              <Button type="button" size="sm" className="!rounded-md" disabled={!publicationAction || pending !== null} isLoading={pending === "published"}
                onClick={() => { if (publicationAction) void run("published", publicationAction, msg("managerActivities.lifecycle.published")); }}>{t("publish")}</Button>
            ) : null}
            {allowed.has("ongoing") ? (
              <Button type="button" size="sm" variant="outline" isLoading={pending === "ongoing"} disabled={pending !== null} onClick={() => void run("ongoing", () => managerActivityService.transition(id, "ongoing", version), msg("managerActivities.lifecycle.markedOngoing"))}>
                {pending === "ongoing" ? t("saving") : t("markOngoing")}
              </Button>
            ) : null}
            {allowed.has("completed") ? (
              <Button type="button" size="sm" variant="outline" isLoading={pending === "completed"} disabled={pending !== null} onClick={() => void run("completed", () => managerActivityService.transition(id, "completed", version), msg("managerActivities.lifecycle.markedCompleted"))}>
                {pending === "completed" ? t("saving") : t("markCompleted")}
              </Button>
            ) : null}
            {allowed.has("cancelled") ? (
              <Button type="button" size="sm" variant="danger" isLoading={pending === "cancelled"} disabled={pending !== null} onClick={() => setConfirmCancel(true)}>
                {t("cancelActivity")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </SurfaceCard>
      {done ? (
        <p role="status" className="text-sm font-medium text-success">
          {tm(done)}
        </p>
      ) : null}
      {problem ? (
        <Alert variant={problem.kind}>
          <span>{tm(problem.text)} </span>
          {problem.reload ? (
            <button type="button" className="font-semibold underline" onClick={onReload}>
              {t("loadLatest")}
            </button>
          ) : null}
          {problem.reasons ? (
            <ul className="mt-2 list-disc pl-5">
              {problem.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      <ConfirmDialog
        open={confirmCancel}
        title={t("question")}
        confirmLabel={t("cancelActivity")}
        confirmVariant="danger"
        cancelLabel={t("keep")}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          void run("cancelled", () => managerActivityService.transition(id, "cancelled", version), msg("managerActivities.lifecycle.cancelled"));
        }}
      >
        <p>{t("warning")}</p>
      </ConfirmDialog>
    </div>
  );
}
