import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/Skeleton";
import { SERVICE_GRID_CLASSES } from "@/features/services/components/card-styles";
import { ProgressSignal } from "@/components/ui/progress/ProgressSignal";

/** Placeholder cards while services load. */
export function ServiceGridSkeleton({ count = 6 }: { count?: number }) {
  const t = useTranslations("services.grid");
  return (
    <div role="status" aria-label={t("loading")} className={SERVICE_GRID_CLASSES}>
      <ProgressSignal />
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-24 rounded-2xl" />
      ))}
    </div>
  );
}
