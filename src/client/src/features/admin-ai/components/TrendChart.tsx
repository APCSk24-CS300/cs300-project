"use client";

import { useLocale, useTranslations } from "next-intl";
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

/**
 * FR-025: requests per day over the last 30 days, one series, so one color and no legend. Each bar names its day and
 * count on hover; the scale shows the busiest day's count; the table under the chart lists the days that had requests.
 */
export function TrendChart({ points }: { points: SeriesPoint[] }) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const days = fillDays(points);
  const withData = days.filter((p) => p.requests > 0 || p.blocked > 0);
  const max = Math.max(1, ...days.map((p) => p.requests));
  const short = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", timeZone: "UTC" });
  return (
    <section aria-labelledby="ai-trend" className="flex flex-col gap-3 rounded-2xl border border-divider bg-surface p-4 shadow-xs">
      <h2 id="ai-trend" className="text-lg font-semibold text-heading">{t("trendTitle")}</h2>
      {withData.length === 0 ? (
        <p className="text-[0.9375rem] text-text-muted">{t("noData")}</p>
      ) : (
        <>
          <div className="flex gap-2" aria-hidden="true">
            <div className="flex h-40 w-12 shrink-0 flex-col justify-between text-right text-[0.75rem] tabular-nums text-text-muted">
              <span>{max.toLocaleString(locale)}</span>
              <span>0</span>
            </div>
            <div className="relative flex h-40 flex-1 items-end gap-[3px] border-b border-l border-divider">
              <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-divider" />
              {days.map((p) => (
                <div key={p.key} className="group flex h-full flex-1 items-end justify-center" title={t("trendBar", { day: short(p.key), count: p.requests })}>
                  <div className="w-full max-w-6 rounded-t-[4px] bg-primary group-hover:bg-primary-dark" style={{ height: `${(p.requests / max) * 100}%`, minHeight: p.requests > 0 ? 2 : 0 }} />
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-between pl-14 text-[0.75rem] tabular-nums text-text-muted" aria-hidden="true">
            <span>{short(days[0]!.key)}</span>
            <span>{short(days[Math.floor(days.length / 2)]!.key)}</span>
            <span>{short(days.at(-1)!.key)}</span>
          </div>
          <details>
            <summary className="cursor-pointer text-[0.8125rem] text-text-muted">{t("showTable")}</summary>
            <table className="mt-2 w-full text-[0.8125rem]">
              <caption className="sr-only">{t("trendTitle")}</caption>
              <thead>
                <tr className="text-left text-text-muted"><th scope="col">{t("day")}</th><th scope="col">{t("requests")}</th><th scope="col">{t("blocked")}</th></tr>
              </thead>
              <tbody>
                {withData.map((p) => (
                  <tr key={p.key} className="tabular-nums"><td>{p.key}</td><td>{p.requests.toLocaleString(locale)}</td><td>{p.blocked.toLocaleString(locale)}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[0.75rem] text-text-muted">{t("trendEmptyDays")}</p>
          </details>
        </>
      )}
    </section>
  );
}
