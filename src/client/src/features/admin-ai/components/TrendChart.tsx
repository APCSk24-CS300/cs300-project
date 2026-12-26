"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type KeyboardEvent } from "react";
import { Panel, usd } from "@/features/admin-ai/components/console";
import { cn } from "@/libs/cn";
import type { SeriesPoint } from "@/features/admin-ai/types/admin-ai";

/** How many days the chart always shows, matching the "last 30 days" of the summary. */
export const TREND_DAYS = 30;

/**
 * The last `days` UTC days ending today (or at the newest point, if that is later), with zero for days that have no
 * requests, so one busy day reads as one bar in a month rather than a bar that fills the chart.
 */
export function fillDays(points: SeriesPoint[], days = TREND_DAYS, today = new Date()): SeriesPoint[] {
  const byKey = new Map(points.map((p) => [p.key, p]));
  const todayKey = today.toISOString().slice(0, 10);
  const newest = points.reduce((max, p) => (p.key > max ? p.key : max), todayKey);
  const end = Date.parse(`${newest}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => {
    const key = new Date(end - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return byKey.get(key) ?? { key, requests: 0, costUsd: 0, blocked: 0 };
  });
}

/** A round upper bound for the scale: 1, 2 or 5 times a power of ten, at least the busiest day. */
function niceMax(value: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return [1, 2, 5, 10].map((m) => m * power).find((v) => v >= value) ?? value;
}

/**
 * FR-025: requests per day over the last 30 days, allowed and blocked stacked, on a scale with gridlines at a quarter,
 * half and three quarters. Hovering a day, or moving through the days with the arrow keys once the chart has focus,
 * highlights it and shows a card with the date, requests, allowed, blocked, cost and the difference from the 30-day
 * average; screen readers hear the same text. The table under the chart lists the days that had requests.
 */
export function TrendChart({ points, filled }: { points: SeriesPoint[]; filled?: SeriesPoint[] }) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const days = filled ?? fillDays(points);
  const withData = days.filter((p) => p.requests > 0 || p.blocked > 0);
  const top = niceMax(Math.max(1, ...days.map((p) => p.requests)));
  const short = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", timeZone: "UTC" });
  const ticks = [1, 0.75, 0.5, 0.25, 0];
  const [active, setActive] = useState<number | null>(null);
  const average = days.reduce((sum, p) => sum + p.requests, 0) / Math.max(1, days.length);
  const long = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString(locale, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
  const n = (v: number) => v.toLocaleString(locale);
  const delta = (v: number) => {
    if (average === 0) return "—";
    const change = ((v - average) / average) * 100;
    return `${change >= 0 ? "+" : "−"}${Math.abs(change).toLocaleString(locale, { maximumFractionDigits: 0 })}%`;
  };
  const day = active === null ? null : days[active] ?? null;
  const describe = (p: SeriesPoint) => `${long(p.key)}: ${t("trendBar", { day: "", count: n(p.requests), blocked: n(p.blocked) }).replace(/^:\s*/, "")}, ${usd(p.costUsd, locale)}`;
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = days.length - 1;
    const from = active ?? last;
    const next = event.key === "ArrowLeft" ? Math.max(0, from - 1) : event.key === "ArrowRight" ? Math.min(last, from + 1)
      : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    if (next === null) { if (event.key === "Escape") setActive(null); return; }
    event.preventDefault();
    setActive(next);
  };
  return (
    <Panel
      id="ai-trend"
      title={t("trendTitle")}
      className="lg:col-span-2"
      actions={(
        <ul className="flex items-center gap-4 text-[0.75rem] text-text-muted" aria-hidden="true">
          <li className="flex items-center gap-1.5 whitespace-nowrap"><span className="size-2.5 rounded-sm bg-primary" />{t("legendAllowed")}</li>
          <li className="flex items-center gap-1.5 whitespace-nowrap"><span className="size-2.5 rounded-sm bg-danger" />{t("legendBlocked")}</li>
        </ul>
      )}
    >
      {withData.length === 0 ? (
        <p className="text-[0.9375rem] text-text-muted">{t("noData")}</p>
      ) : (
        <>
          <div className="flex gap-2">
            <div aria-hidden="true" className="relative h-48 w-10 shrink-0 font-mono text-[0.6875rem] tabular-nums text-text-muted">
              {ticks.filter((f) => f === 0 || f === 0.5 || f === 1).map((f) => (
                <span key={f} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - f) * 100}%` }}>{Math.round(top * f).toLocaleString(locale)}</span>
              ))}
            </div>
            <div
              role="group"
              tabIndex={0}
              aria-label={`${t("trendTitle")}. ${t("chartKeys")}`}
              onKeyDown={onKey}
              onFocus={() => setActive((current) => current ?? days.length - 1)}
              onBlur={() => setActive(null)}
              onMouseLeave={() => setActive(null)}
              className="relative h-48 flex-1 rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus-ring"
            >
              {ticks.map((f) => (
                <div key={f} aria-hidden="true" className={f === 0 ? "absolute inset-x-0 border-t border-border-subtle" : "absolute inset-x-0 border-t border-dashed border-divider"} style={{ top: `${(1 - f) * 100}%` }} />
              ))}
              <div aria-hidden="true" className="absolute inset-0 flex items-end px-0.5">
                {days.map((p, i) => {
                  const allowed = Math.max(0, p.requests - p.blocked);
                  const on = active === i;
                  return (
                    <div key={p.key} onMouseEnter={() => setActive(i)} className={cn("relative flex h-full flex-1 cursor-crosshair flex-col items-center justify-end rounded-t-sm px-[1.5px]", on && "bg-hover-tint")}>
                      {on ? <span className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-border-strong" /> : null}
                      <div className={cn("relative flex w-full max-w-5 flex-col justify-end overflow-hidden rounded-t-[3px] transition-opacity", active !== null && !on && "opacity-45")} style={{ height: `${(p.requests / top) * 100}%`, minHeight: p.requests > 0 ? 2 : 0 }}>
                        {p.blocked > 0 ? <div className="w-full bg-danger" style={{ height: `${(p.blocked / Math.max(1, p.requests)) * 100}%`, minHeight: 2 }} /> : null}
                        {allowed > 0 ? <div className="w-full flex-1 bg-primary" /> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
              {day && active !== null ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 z-10 w-56 rounded-lg border border-divider bg-surface p-3 text-[0.8125rem] shadow-lg"
                  style={active < days.length / 2
                    ? { left: `calc(${((active + 1) / days.length) * 100}% + 8px)` }
                    : { right: `calc(${((days.length - active) / days.length) * 100}% + 8px)` }}
                >
                  <p className="font-semibold text-heading">{long(day.key)}</p>
                  <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums">
                    <dt className="text-text-muted">{t("requests")}</dt><dd className="text-right font-semibold text-heading">{n(day.requests)}</dd>
                    <dt className="flex items-center gap-1.5 text-text-muted"><span className="size-2 rounded-sm bg-primary" />{t("legendAllowed")}</dt><dd className="text-right">{n(Math.max(0, day.requests - day.blocked))}</dd>
                    <dt className="flex items-center gap-1.5 text-text-muted"><span className="size-2 rounded-sm bg-danger" />{t("legendBlocked")}</dt><dd className={cn("text-right", day.blocked > 0 && "text-danger")}>{n(day.blocked)}</dd>
                    <dt className="text-text-muted">{t("tipCost")}</dt><dd className="text-right">{usd(day.costUsd, locale)}</dd>
                  </dl>
                  <p className="mt-2 border-t border-divider pt-2 text-[0.75rem] text-text-muted">{t("tipVsAvg", { delta: delta(day.requests) })}</p>
                </div>
              ) : null}
              <p className="sr-only" aria-live="polite">{day ? `${describe(day)}. ${t("tipVsAvg", { delta: delta(day.requests) })}` : ""}</p>
            </div>
          </div>
          <div className="mt-2 flex justify-between pl-12 font-mono text-[0.6875rem] tabular-nums text-text-muted" aria-hidden="true">
            <span>{short(days[0]!.key)}</span>
            <span>{short(days[Math.floor(days.length / 2)]!.key)}</span>
            <span>{short(days.at(-1)!.key)}</span>
          </div>
          <details className="mt-3">
            <summary className="cursor-pointer text-[0.8125rem] text-text-muted">{t("showTable")}</summary>
            <table className="mt-2 w-full text-[0.8125rem]">
              <caption className="sr-only">{t("trendTitle")}</caption>
              <thead>
                <tr className="text-left text-text-muted"><th scope="col">{t("day")}</th><th scope="col" className="text-right">{t("requests")}</th><th scope="col" className="text-right">{t("blocked")}</th></tr>
              </thead>
              <tbody>
                {withData.map((p) => (
                  <tr key={p.key} className="border-t border-divider/60 tabular-nums"><td className="py-1">{p.key}</td><td className="text-right">{p.requests.toLocaleString(locale)}</td><td className="text-right">{p.blocked.toLocaleString(locale)}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[0.75rem] text-text-muted">{t("trendEmptyDays")}</p>
          </details>
        </>
      )}
    </Panel>
  );
}
