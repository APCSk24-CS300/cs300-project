import { Skeleton } from "@/components/ui/Skeleton";
import { ProgressSignal } from "@/components/ui/progress/ProgressSignal";

/** Placeholder cards while services load. */
export function ServiceGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading university services" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      <ProgressSignal />
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-[76px] rounded-2xl" />
      ))}
    </div>
  );
}
