import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { LockIcon } from "@/components/icons/LockIcon";

/** Shared no-permission presentation (FR-020, FR-021). */
export function ForbiddenView({ dashboardHref }: { dashboardHref: string }) {
  const t = useTranslations("shell");
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <EmptyState
        className="w-full max-w-lg border-border-subtle shadow-xs"
        icon={
          <span className="flex size-16 items-center justify-center rounded-full bg-danger-surface text-danger">
            <LockIcon className="size-8" />
          </span>
        }
        title={t("forbiddenTitle")}
        description={t("forbiddenDescription")}
        action={<Button href={dashboardHref}>{t("forbiddenAction")}</Button>}
      />
    </div>
  );
}
