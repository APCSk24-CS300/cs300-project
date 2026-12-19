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
      <SwitchControl
        checked={checked}
        onChange={onChange}
        labelledBy={`${id}-label`}
        describedBy={descriptionId}
      />
    </div>
  );
}

type SwitchControlProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name when there is no visible label element. */
  label?: string;
  labelledBy?: string;
  describedBy?: string;
  /** Not changeable. `locked` keeps it focusable (aria-disabled) so a screen reader can reach its explanation. */
  disabled?: boolean;
  locked?: boolean;
  className?: string;
};

/** The bare switch (a native button, role="switch"), for tables and rows that bring their own label. */
export function SwitchControl({ checked, onChange, label, labelledBy, describedBy, disabled = false, locked = false, className }: SwitchControlProps) {
  const inert = disabled || locked;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-disabled={inert || undefined}
      disabled={disabled && !locked}
      onClick={() => {
        if (!inert) onChange(!checked);
      }}
      className={cn("inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-pill", inert ? "cursor-not-allowed" : "cursor-pointer", className)}
    >
      <span aria-hidden="true" className={cn("relative h-7 w-12 rounded-pill border-2 transition-colors", checked ? "border-primary bg-primary" : "border-border-strong bg-surface-muted", inert && "opacity-55")}>
        {/* Placed with `left`: the reduced-motion rules in globals.css cancel every `translate`. */}
        <span className={cn("absolute top-0.5 size-5 rounded-pill transition-[left]", checked ? "left-5.5 bg-on-primary" : "left-0.5 bg-border-strong")} />
      </span>
    </button>
  );
}
