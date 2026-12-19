import type { ReactNode } from "react";
import { cn } from "@/libs/cn";

type FilterBarProps = {
  children: ReactNode;
  className?: string;
};

/** Consistent search and filter toolbar container across list/directory pages. */
export function FilterBar({ children, className }: FilterBarProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4 rounded-2xl border border-divider bg-surface p-4 shadow-xs sm:flex-row sm:items-end sm:p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}
