"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/libs/cn";

export const TOOL_CLASS =
  "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md px-2 text-sm font-medium text-text transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

export interface ToolMenuItem {
  key: string;
  label: string;
  /** Set for a toggle or a choice; shown as a check mark and as `aria-checked`. */
  checked?: boolean;
  /** Keyboard shortcut shown beside the label. */
  shortcut?: string;
  adornment?: ReactNode;
  className?: string;
  onSelect: () => void;
}

type Props = {
  /** Accessible name and tooltip of the button that opens the menu. */
  label: string;
  trigger: ReactNode;
  items: ToolMenuItem[];
  disabled?: boolean;
  /** The button looks pressed (a format of the menu applies to the selection). */
  active?: boolean;
  /** Longer hover text, for example with shortcuts; the label when absent. */
  tooltip?: string;
};

/**
 * A toolbar button that opens a small menu. Keyboard: Enter or Space opens it and moves to the first item, arrows move, Escape closes and
 * returns to the button, Tab leaves. The mouse never takes the focus from the writing area, so the selection is kept.
 */
export function ToolMenu({ label, trigger, items, disabled, active, tooltip }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLButtonElement>("[role^=menuitem]")?.focus();
  }, [open]);

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) button.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const entries = Array.from(list.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]") ?? []);
    const at = entries.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? entries.length - 1 : (at + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length;
    entries[next]?.focus();
  }

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (open && !root.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={tooltip ?? label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
        className={cn(TOOL_CLASS, active && "bg-info-surface text-primary")}
      >
        {trigger}
        <span aria-hidden="true" className="text-[0.625rem] text-text-muted">▾</span>
      </button>
      {open ? (
        <div ref={list} id={menuId} role="menu" aria-label={label} className="absolute left-0 top-full z-20 mt-1 min-w-44 origin-top-left animate-pop-in rounded-lg border border-border-subtle bg-surface p-1 shadow-card">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              aria-checked={item.checked}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                close(false);
                item.onSelect();
              }}
              className={cn("flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-text hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-2 focus-visible:outline-focus-ring", item.checked && "text-primary")}
            >
              <span aria-hidden="true" className="w-3 text-xs">{item.checked ? "✓" : ""}</span>
              {item.adornment}
              <span className={cn("flex-1", item.className)}>{item.label}</span>
              {item.shortcut ? <span aria-hidden="true" className="text-xs text-text-muted">{item.shortcut}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
