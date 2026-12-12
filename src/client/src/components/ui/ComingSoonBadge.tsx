import { useTranslations } from "next-intl";
import { cn } from "@/libs/cn";

/** Shared "Coming soon" marker for unbuilt destinations (FR-024, FR-024a). */
export function ComingSoonBadge({ className }: { className?: string }) {
  const t = useTranslations("common");
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-pill bg-hover-tint px-2 py-0.5 text-[0.6875rem] font-semibold uppercase tracking-wide text-text-muted",
        className,
      )}
    >
      {t("comingSoon")}
    </span>
  );
}
