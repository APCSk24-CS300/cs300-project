import type { ReactNode } from "react";
import { cn } from "@/libs/cn";

/** Shared pieces of the AI monitoring console: one panel frame, a sparkline, and number formats. */

export function Panel({ id, title, actions, children, className }: {
  id: string;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col rounded-xl border border-divider bg-surface", className)}>
      <header className="flex min-h-11 items-center justify-between gap-3 border-b border-divider px-4 py-2">
        <h2 id={id} className="text-[0.8125rem] font-semibold uppercase tracking-[0.06em] text-text-muted">{title}</h2>
        {actions}
      </header>
      <div className="flex min-w-0 flex-1 flex-col p-4">{children}</div>
    </section>
  );
}

/** A small line of the values, for trend at a glance next to a figure; decorative, so hidden from screen readers. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const step = 100 / (values.length - 1);
  const points = values.map((v, i) => `${(i * step).toFixed(2)},${(28 - (v / max) * 26).toFixed(2)}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true" className={cn("h-7 w-full overflow-visible", className)}>
      <polyline points={`0,30 ${points} 100,30`} className="fill-primary/10 stroke-none" />
      <polyline points={points} vectorEffect="non-scaling-stroke" className="fill-none stroke-primary" strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

/** 262900 as "262.9K" in the locale's digits. */
export function compact(value: number, locale: string): string {
  return value.toLocaleString(locale, { notation: "compact", maximumFractionDigits: 1 });
}

/** Milliseconds as "2.1 s", or "850 ms" under a second. */
export function duration(ms: number, locale: string): string {
  return ms < 1000 ? `${ms.toLocaleString(locale)} ms` : `${(ms / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} s`;
}

export function usd(value: number, locale: string): string {
  const digits = value > 0 && value < 0.01 ? 4 : 2;
  return value.toLocaleString(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: digits });
}

export function percent(value: number, locale: string): string {
  return `${value.toLocaleString(locale, { maximumFractionDigits: 1 })}%`;
}

/** Removes the spaces a grouped number is shown with: "1 000 000" back to "1000000". */
export function ungroup(text: string): string {
  return text.replace(/[\s\u00a0\u202f]/g, "");
}

/**
 * Groups a plain number's digits by three with `separator` ("100000000" as "100 000 000"), keeping a "." decimal part;
 * anything that is not a plain number is returned unchanged, so a typo stays visible.
 */
export function groupDigits(text: string, separator = "\u00a0"): string {
  const match = /^(-?)(\d+)(\.\d*)?$/.exec(ungroup(text));
  if (!match) return text;
  return `${match[1]}${match[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, separator)}${match[3] ?? ""}`;
}
