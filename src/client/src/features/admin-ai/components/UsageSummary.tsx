"use client";

import { useLocale, useTranslations } from "next-intl";
import type { UsageSummary as Summary } from "@/features/admin-ai/types/admin-ai";

/** FR-025: the headline figures of the last 30 days and this month's cost against the budget. */
export function UsageSummary({ summary }: { summary: Summary }) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const n = (v: number) => v.toLocaleString(locale);
  const usd = (v: number) => v.toLocaleString(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const tiles = [
    { label: t("requests"), value: n(summary.requests) },
    { label: t("users"), value: n(summary.uniqueUsers) },
    { label: t("tokens"), value: n(summary.inputTokens + summary.outputTokens) },
    { label: t("blocked"), value: n(summary.blocked) },
    { label: t("latency"), value: summary.latencyMs.p95 === null ? "—" : t("latencyValue", { p50: summary.latencyMs.p50 ?? 0, p95: summary.latencyMs.p95 }) },
    { label: t("cost30"), value: usd(summary.costUsd) },
  ];
  const percent = Math.min(100, Math.max(0, summary.budgetUsedPercent));
  return (
    <section aria-labelledby="ai-usage-summary" className="flex flex-col gap-4">
      <h2 id="ai-usage-summary" className="text-lg font-semibold text-heading">{t("summaryTitle")}</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-2xl border border-divider bg-surface p-4 shadow-xs">
            <dt className="text-[0.8125rem] text-text-muted">{tile.label}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums text-heading">{tile.value}</dd>
          </div>
        ))}
      </dl>
      <div className="rounded-2xl border border-divider bg-surface p-4 shadow-xs">
        <p id="ai-budget-label" className="text-[0.9375rem] font-semibold text-heading">
          {t("budget", { cost: usd(summary.monthCostUsd), budget: usd(summary.budgetUsd) })}
        </p>
        <div
          role="meter"
          aria-labelledby="ai-budget-label"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          aria-valuetext={t("budgetPercent", { percent: summary.budgetUsedPercent })}
          className="mt-3 h-2 w-full overflow-hidden rounded-full bg-divider"
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
        </div>
        <p className="mt-2 text-[0.8125rem] tabular-nums text-text-muted">{t("budgetPercent", { percent: summary.budgetUsedPercent })}</p>
      </div>
    </section>
  );
}
