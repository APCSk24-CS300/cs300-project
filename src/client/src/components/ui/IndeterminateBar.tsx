import { cn } from "@/libs/cn";

/** For an action whose progress is unknown (for example saving a picture). */
export function IndeterminateBar({ label, className }: { label: string; className?: string }) {
  return (
    <div role="progressbar" aria-label={label} className={cn("h-1.5 w-full overflow-hidden rounded-pill bg-surface-muted", className)}>
      <div aria-hidden="true" className="indeterminate-bar h-full w-2/5 rounded-pill bg-primary" />
    </div>
  );
}
