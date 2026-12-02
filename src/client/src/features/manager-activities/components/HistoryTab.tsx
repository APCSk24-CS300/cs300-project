"use client";

import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { Pagination } from "@/components/ui/Pagination";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { Tag } from "@/components/ui/Tag";
import { vnDateTime } from "@/features/manager-activities/mappers/format";
import { actionLabel, fieldLabel, historyValue, parentBadge } from "@/features/manager-activities/mappers/history";
import { managerHistoryService } from "@/features/manager-activities/services/manager-history.service";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";

/**
 * Every recorded change of an activity, newest first: who, from which organization, when, and the changed fields before and after.
 * A change made from a parent scope carries a badge (spec 007 FR-057, FR-058). Read only.
 */
export function HistoryTab({ activityId }: { activityId: string }) {
  const [page, setPage] = useState(1);
  const list = useAsyncResource(() => managerHistoryService.list(activityId, page), [activityId, page]);

  if (list.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;
  if (list.status === "loading") return <LoadingState variant="page" label="Loading the history" />;
  if (list.status === "error" || !list.data) {
    if (isApiError(list.error) && list.error.status === 404) {
      return <EmptyState title="Activity not found" description="It may not exist, or it belongs to another organization." />;
    }
    return <ErrorState title="The history could not be loaded" description={toUserMessage(list.error, "load")} onRetry={list.retry} />;
  }
  if (list.data.totalItems === 0) return <EmptyState title="No changes recorded" description="Changes to this activity will appear here." />;

  return (
    <div className="flex flex-col gap-4 pt-4">
      <ol aria-label="Changes, newest first" className="flex flex-col gap-3">
        {list.data.items.map((entry) => {
          const badge = parentBadge(entry);
          return (
            <li key={entry.entryId}>
              <SurfaceCard className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-heading">{actionLabel(entry.action)}</h2>
                  {badge ? <Tag>{badge}</Tag> : null}
                </div>
                <p className="text-sm text-text-muted">
                  {entry.actorName ?? "Unknown person"} · {entry.actorOrganizationName ?? "Organization not recorded"} · {vnDateTime(entry.occurredAt)}
                </p>
                {entry.changes.length > 0 ? (
                  <dl className="flex flex-col gap-2 text-sm">
                    {entry.changes.map((change) => (
                      <div key={change.field} className="grid gap-1 sm:grid-cols-[12rem_1fr_1fr]">
                        <dt className="font-semibold text-heading">{fieldLabel(change.field)}</dt>
                        <dd className="break-words text-text-muted">
                          <span className="font-medium">Before: </span>
                          {historyValue(change.field, change.before)}
                        </dd>
                        <dd className="break-words text-text">
                          <span className="font-medium">After: </span>
                          {historyValue(change.field, change.after)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </SurfaceCard>
            </li>
          );
        })}
      </ol>
      {list.data.totalPages > 1 ? <Pagination page={list.data.page} totalPages={list.data.totalPages} onPageChange={setPage} /> : null}
    </div>
  );
}
