import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";

type PaginationProps = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  labels?: { navigation: string; previous: string; next: string; position: string };
};

export function Pagination({ page, totalPages, onPageChange, disabled = false, labels }: PaginationProps) {
  const t = useTranslations("ui");
  return (
    <nav
      aria-label={labels?.navigation ?? t("pagination")}
      className="flex items-center justify-between gap-3 rounded-2xl border border-divider bg-surface px-4 py-2.5 shadow-xs"
    >
      <Button
        variant="ghost"
        size="sm"
        className="border border-divider bg-surface hover:bg-surface-muted"
        disabled={disabled || page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        {labels?.previous ?? t("previous")}
      </Button>
      <p className="text-sm font-medium text-text-muted tabular-nums" aria-live="polite">
        {labels?.position ?? t("pageOf", { page: String(page), totalPages: String(totalPages) })}
      </p>
      <Button
        variant="ghost"
        size="sm"
        className="border border-divider bg-surface hover:bg-surface-muted"
        disabled={disabled || page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        {labels?.next ?? t("next")}
      </Button>
    </nav>
  );
}
