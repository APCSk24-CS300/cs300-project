"use client";

import { useLocale, useTranslations } from "next-intl";
import type { SeriesPoint } from "@/features/admin-ai/types/admin-ai";

/**
 * FR-025: requests per day over the range, one series, so one color and no legend. Each bar names its day and count
 * on hover and to screen readers; the table under the chart holds the same figures.
 */
export function TrendChart({ points }: { points: SeriesPoint[] }) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const max = Math.max(1, ...points.map((p) => p.requests));
  return (
    <section aria-labelledby="ai-trend" className="flex flex-col gap-3 rounded-2xl border border-divider bg-surface p-4 shadow-xs">
      <h2 id="ai-trend" className="text-lg font-semibold text-heading">{t("trendTitle")}</h2>
      {points.length === 0 ? (
        <p className="text-[0.9375rem] text-text-muted">{t("noData")}</p>
      ) : (
        <>
          <div className="flex h-40 items-end gap-[2px] border-b border-divider" aria-hidden="true">
            {points.map((p) => (
              <div key={p.key} className="group relative flex h-full flex-1 items-end" title={t("trendBar", { day: p.key, count: p.requests })}>
                <div className="w-full rounded-t-[4px] bg-primary group-hover:bg-primary-dark" style={{ height: `${(p.requests / max) * 100}%`, minHeight: p.requests > 0 ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[0.75rem] tabular-nums text-text-muted" aria-hidden="true">
            <span>{points[0]!.key}</span>
            <span>{points.at(-1)!.key}</span>
          </div>
          <details>
            <summary className="cursor-pointer text-[0.8125rem] text-text-muted">{t("showTable")}</summary>
            <table className="mt-2 w-full text-[0.8125rem]">
              <caption className="sr-only">{t("trendTitle")}</caption>
              <thead>
                <tr className="text-left text-text-muted"><th scope="col">{t("day")}</th><th scope="col">{t("requests")}</th><th scope="col">{t("blocked")}</th></tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.key} className="tabular-nums"><td>{p.key}</td><td>{p.requests.toLocaleString(locale)}</td><td>{p.blocked.toLocaleString(locale)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
