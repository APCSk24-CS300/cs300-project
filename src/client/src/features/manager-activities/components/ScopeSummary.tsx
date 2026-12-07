"use client";

import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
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
  const t = useTranslations("managerActivities.scope");
  const tm = useMessage();
  const scope = useManagerScope();
  if (scope.status === "loading") return <Skeleton className="h-5 w-72" />;
  if (scope.status === "error" || scope.status === "forbidden" || !scope.data) {
    return (
      <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-text-muted">
        <span>{t("failed", { reason: tm(toUserMessage(scope.error, "load")) })}</span>
        <Button variant="ghost" size="sm" onClick={scope.retry}>
          {t("retry")}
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
