"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { managerActivityService } from "@/features/manager-activities/services/manager-activity.service";
import { STATUS_LABEL, type ManagerActivity, type VersionedActivity } from "@/features/manager-activities/types/manager-activities";

type Props = {
  activity: ManagerActivity;
  version: number;
  /** The manager is linked to this activity (ActivityManage); the server checks it again on every call. */
  canManage: boolean;
  onChanged: (next: VersionedActivity) => void;
  onReload: () => void;
};

type Problem = { kind: "error" | "warning"; text: string; reasons?: string[]; reload?: boolean } | null;

/**
 * Publish and the lifecycle moves of UC-18 (step 6, A5 to A7): Draft to Published to Ongoing to Completed, or Cancelled. The buttons
 * shown are the moves the server listed in `allowedTransitions`; a refused publish lists every reason and leaves the draft alone.
 */
export function LifecycleControls({ activity, version, canManage, onChanged, onReload }: Props) {
  const [pending, setPending] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const allowed = new Set<string>(activity.allowedTransitions);

  async function run(label: string, action: () => Promise<VersionedActivity>, success: string) {
    if (pending) return;
    setPending(label);
    setProblem(null);
    setDone(null);
    try {
      const next = await action();
      setDone(success);
      onChanged(next);
    } catch (error) {
      if (!isApiError(error)) setProblem({ kind: "error", text: toUserMessage(error, "load") });
      else if (error.code === "NOT_PUBLISHABLE") setProblem({ kind: "error", text: "This draft cannot be published yet. It stays a draft.", reasons: error.details.map((d) => d.message) });
      else if (error.code === "PRECONDITION_FAILED") setProblem({ kind: "warning", text: "Someone else changed this activity. Nothing was done.", reload: true });
      else if (error.code === "INVALID_TRANSITION") setProblem({ kind: "error", text: error.message });
      else setProblem({ kind: "error", text: error.message || toUserMessage(error, "load") });
    } finally {
      setPending(null);
    }
  }

  const id = activity.activityId;
  return (
    <div className="flex flex-col gap-3">
      <SurfaceCard className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <StatusBadge status={activity.status} />
          <span className="text-sm text-text-muted">{STATUS_LABEL[activity.status]}</span>
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2.5">
            {allowed.has("published") ? (
              <Button type="button" size="sm" isLoading={pending === "publish"} disabled={pending !== null} onClick={() => void run("publish", () => managerActivityService.publish(id, version), "Published. Eligible students can now see it.")}>
                {pending === "publish" ? "Publishing…" : "Publish"}
              </Button>
            ) : null}
            {allowed.has("ongoing") ? (
              <Button type="button" size="sm" variant="outline" isLoading={pending === "ongoing"} disabled={pending !== null} onClick={() => void run("ongoing", () => managerActivityService.transition(id, "ongoing", version), "Marked as ongoing.")}>
                {pending === "ongoing" ? "Saving…" : "Mark as ongoing"}
              </Button>
            ) : null}
            {allowed.has("completed") ? (
              <Button type="button" size="sm" variant="outline" isLoading={pending === "completed"} disabled={pending !== null} onClick={() => void run("completed", () => managerActivityService.transition(id, "completed", version), "Marked as completed.")}>
                {pending === "completed" ? "Saving…" : "Mark as completed"}
              </Button>
            ) : null}
            {allowed.has("cancelled") ? (
              <Button type="button" size="sm" variant="danger" isLoading={pending === "cancelled"} disabled={pending !== null} onClick={() => setConfirmCancel(true)}>
                Cancel activity
              </Button>
            ) : null}
          </div>
        ) : null}
      </SurfaceCard>
      {done ? (
        <p role="status" className="text-sm font-medium text-success">
          {done}
        </p>
      ) : null}
      {problem ? (
        <Alert variant={problem.kind}>
          <span>{problem.text} </span>
          {problem.reload ? (
            <button type="button" className="font-semibold underline" onClick={onReload}>
              Load the latest version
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
        title="Cancel this activity?"
        confirmLabel="Cancel activity"
        cancelLabel="Keep activity"
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          void run("cancelled", () => managerActivityService.transition(id, "cancelled", version), "The activity was cancelled and its participants were told.");
        }}
      >
        <p>Cancelling cannot be undone. People who registered or follow this activity are notified.</p>
      </ConfirmDialog>
    </div>
  );
}
