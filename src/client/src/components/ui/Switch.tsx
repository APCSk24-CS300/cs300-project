"use client";

import { useId } from "react";
import { cn } from "@/libs/cn";

type SwitchProps = {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

/** An on/off setting. A native button, so Space and Enter work; the state is announced through role="switch". */
export function Switch({ label, description, checked, onChange }: SwitchProps) {
  const id = useId();
  const descriptionId = description ? `${id}-description` : undefined;
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <span id={`${id}-label`} className="block text-[0.9375rem] font-semibold text-heading">
          {label}
        </span>
        {description ? (
          <span id={descriptionId} className="mt-0.5 block text-[0.8125rem] leading-snug text-text-muted">
            {description}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={descriptionId}
        onClick={() => onChange(!checked)}
        className="inline-flex h-11 w-14 shrink-0 cursor-pointer items-center justify-center rounded-pill"
      >
        <span aria-hidden="true" className={cn("relative h-7 w-12 rounded-pill border-2 transition-colors", checked ? "border-primary bg-primary" : "border-border-strong bg-surface-muted")}>
          {/* Placed with `left`: the reduced-motion rules in globals.css cancel every `translate`. */}
          <span className={cn("absolute top-0.5 size-5 rounded-pill transition-[left]", checked ? "left-5.5 bg-on-primary" : "left-0.5 bg-border-strong")} />
        </span>
      </button>
    </div>
  );
}
