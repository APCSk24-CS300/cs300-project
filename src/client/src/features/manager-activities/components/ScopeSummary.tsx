"use client";

import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useManagerScope } from "@/features/manager-activities/hooks/useManagerActivities";
import { toUserMessage } from "@/libs/error-messages";

/**
 * The line above the activity list: what this manager covers, for example "Managing: Faculty of IT (includes 3 clubs)" (D-053, D-081).
 * The server derives the scope on every request, so the line is read each time the list opens and a change by an administrator shows up
 * on the next visit. A failed read says so with a retry; it never shows an old line.
 */
export function ScopeSummary() {
  const scope = useManagerScope();
  if (scope.status === "loading") return <Skeleton className="h-5 w-72" />;
  if (scope.status === "error" || scope.status === "forbidden" || !scope.data) {
    return (
      <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-text-muted">
        <span>Your scope could not be loaded. {toUserMessage(scope.error, "load")}</span>
        <Button variant="ghost" size="sm" onClick={scope.retry}>
          Retry
        </Button>
      </p>
    );
  }
  return (
    <p data-testid="scope-summary" className="text-sm font-medium text-text">
      {scope.data.summary.label}
    </p>
  );
}
