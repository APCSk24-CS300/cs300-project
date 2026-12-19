import type { ReactNode } from "react";
import { ClockIcon, HourglassIcon, PinIcon } from "@/features/activity-discovery/components/Icons";
import { cn } from "@/libs/cn";

export interface FactCell {
  label: string;
  primary: string;
  secondary?: string | null;
  /** A short highlighted line, such as a relative time. */
  accent?: string | null;
  /** Links or chips under the text. */
  extra?: ReactNode;
}

const TONES = {
  when: { tile: "bg-info-surface text-primary", accent: "text-primary", label: "text-text-muted", cell: "" },
  where: { tile: "bg-success-surface text-success", accent: "text-primary", label: "text-text-muted", cell: "@4xl/detail:flex-[1.4_1_0%]" },
  closes: { tile: "bg-warning-surface text-warning", accent: "text-warning", label: "text-warning", cell: "@4xl/detail:bg-warning-surface/40" },
} as const;

const ICONS = { when: ClockIcon, where: PinIcon, closes: HourglassIcon } as const;

function Cell({ kind, fact }: { kind: keyof typeof TONES; fact: FactCell }) {
  const tone = TONES[kind];
  const Icon = ICONS[kind];
  return (
    <div className={cn("flex min-w-0 items-center gap-3 border-b border-divider py-3 last:border-b-0 @4xl/detail:flex-1 @4xl/detail:items-start @4xl/detail:gap-3.5 @4xl/detail:border-r @4xl/detail:border-b-0 @4xl/detail:px-6 @4xl/detail:py-5.5 @4xl/detail:last:border-r-0", tone.cell)}>
      <span aria-hidden="true" className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl @4xl/detail:size-11 @4xl/detail:rounded-[14px]", tone.tile)}>
        <Icon className="size-5 @4xl/detail:size-5.5" />
      </span>
      <div className="min-w-0">
        <p className={cn("m-0 sr-only text-[0.71875rem] font-bold tracking-[0.08em] uppercase @4xl/detail:not-sr-only", tone.label)}>{fact.label}</p>
        <div>
          <span className="block text-[0.9375rem] font-bold break-words text-heading @4xl/detail:mt-1 @4xl/detail:text-[1.1875rem] @4xl/detail:font-extrabold">{fact.primary}</span>
          {fact.secondary ? <span className="mt-0.5 block text-[0.78125rem] leading-snug break-words text-text @4xl/detail:text-[0.90625rem]">{fact.secondary}</span> : null}
          {fact.accent ? <span className={cn("mt-1 block text-[0.78125rem] font-bold @4xl/detail:mt-1.5", tone.accent)}>{fact.accent}</span> : null}
          {fact.extra ? <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">{fact.extra}</span> : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Date and time, location and registration deadline, overlapping the bottom of the hero. Three cells with dividers on desktop, three
 * stacked rows on a phone (the labels stay for screen readers there).
 */
export function KeyFactsStrip({ when, where, closes, className }: { when: FactCell; where: FactCell; closes: FactCell; className?: string }) {
  return (
    <div className={cn("relative -mt-10 flex flex-col overflow-hidden rounded-[18px] border border-divider bg-surface px-4 py-1.5 shadow-lg @4xl/detail:mx-6 @4xl/detail:-mt-14 @4xl/detail:flex-row @4xl/detail:rounded-[22px] @4xl/detail:p-0", className)}>
      <Cell kind="when" fact={when} />
      <Cell kind="where" fact={where} />
      <Cell kind="closes" fact={closes} />
    </div>
  );
}

/** A link inside a fact cell (Open in Maps, Join online session): opens a new tab, never with the page's opener. */
export function FactLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center text-[0.78125rem] font-bold text-primary underline underline-offset-2">
      {children}
    </a>
  );
}

export function FactChip({ children }: { children: ReactNode }) {
  return <span className="rounded-pill bg-info-surface px-2 py-0.5 text-xs font-semibold text-primary">{children}</span>;
}
