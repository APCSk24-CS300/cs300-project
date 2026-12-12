import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { cn } from "@/libs/cn";
import { Button } from "@/components/ui/Button";

type ErrorStateProps = {
  title?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
};

export function ErrorState({
  title,
  description,
  onRetry,
  retryLabel,
  className,
}: ErrorStateProps) {
  const t = useTranslations();
  const tm = useMessage();
  return (
    <div
      className={cn(
        "flex min-h-[360px] animate-fade-up flex-col items-center justify-center rounded-card border border-divider bg-surface px-6 py-12 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="mb-4 flex size-12 items-center justify-center rounded-full bg-danger-surface text-2xl text-danger"
      >
        !
      </span>
      <p className="text-lg font-semibold text-text">{tm(title) ?? t("ui.somethingWrong")}</p>
      {description ? (
        <p className="mt-2 max-w-md text-sm leading-6 text-text-muted">
          {tm(description)}
        </p>
      ) : null}
      {onRetry ? (
        <Button className="mt-6" onClick={onRetry}>
          {retryLabel ?? t("common.retry")}
        </Button>
      ) : null}
    </div>
  );
}
