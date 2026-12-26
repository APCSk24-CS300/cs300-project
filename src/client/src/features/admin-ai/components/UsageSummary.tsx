"use client";

import { useLocale, useTranslations } from "next-intl";
import { Sparkline, compact, duration, percent, usd } from "@/features/admin-ai/components/console";
import type { SeriesPoint, UsageSummary as Summary } from "@/features/admin-ai/types/admin-ai";

/**
 * FR-025: the headline figures of the last 30 days as one metric strip. Each cell has a label, the figure, one line of
 * context, and where a daily series exists, a sparkline of it.
 */
export function UsageSummary({ summary, days = [] }: { summary: Summary; days?: SeriesPoint[] }) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const n = (v: number) => v.toLocaleString(locale);
  const tokens = summary.inputTokens + summary.outputTokens;
  const activeDays = Math.max(1, days.length);
  const blockRate = summary.requests > 0 ? (summary.blocked / summary.requests) * 100 : 0;
  const p95Slow = summary.latencyMs.p95 !== null && summary.latencyMs.p95 > 10_000;
  const cells: { label: string; value: string; sub: string; spark?: number[]; tone?: "warning" }[] = [
    { label: t("requests"), value: n(summary.requests), sub: t("perDay", { n: n(Math.round(summary.requests / activeDays)) }), spark: days.map((d) => d.requests) },
    { label: t("users"), value: n(summary.uniqueUsers), sub: t("perUser", { n: (summary.uniqueUsers > 0 ? summary.requests / summary.uniqueUsers : 0).toLocaleString(locale, { maximumFractionDigits: 1 }) }) },
    { label: t("tokens"), value: compact(tokens, locale), sub: t("tokensSplit", { input: compact(summary.inputTokens, locale), output: compact(summary.outputTokens, locale) }) },
    { label: t("blockRate"), value: percent(blockRate, locale), sub: t("blockedCount", { n: n(summary.blocked) }), spark: days.map((d) => d.blocked) },
    {
      label: t("latencyP50"),
      value: summary.latencyMs.p50 === null ? "—" : duration(summary.latencyMs.p50, locale),
      sub: summary.latencyMs.p95 === null ? "—" : t("latencyP95", { value: duration(summary.latencyMs.p95, locale) }),
      tone: p95Slow ? "warning" : undefined,
    },
    { label: t("cost30"), value: usd(summary.costUsd, locale), sub: t("cost30Sub", { percent: summary.budgetUsedPercent.toLocaleString(locale, { maximumFractionDigits: 1 }) }), spark: days.map((d) => d.costUsd) },
  ];
  return (
    <section aria-labelledby="ai-usage-summary" className="flex flex-col gap-2">
      <h2 id="ai-usage-summary" className="text-[0.8125rem] font-semibold uppercase tracking-[0.06em] text-text-muted">{t("summaryTitle")}</h2>
      <dl className="grid grid-cols-2 overflow-hidden rounded-xl border border-divider bg-divider [gap:1px] sm:grid-cols-3 xl:grid-cols-6">
        {cells.map((cell) => (
          <div key={cell.label} className="flex min-w-0 flex-col gap-1 bg-surface px-4 pb-3 pt-3.5">
            <dt className="truncate text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-text-muted">{cell.label}</dt>
            <dd className="flex min-w-0 flex-col gap-1">
              <span className="text-[1.625rem] font-semibold leading-none tracking-tight tabular-nums text-heading">{cell.value}</span>
              <span className={cell.tone === "warning" ? "truncate text-[0.75rem] font-semibold text-warning" : "truncate text-[0.75rem] text-text-muted"}>{cell.sub}</span>
              <span className="mt-1 h-7">{cell.spark ? <Sparkline values={cell.spark} /> : null}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
