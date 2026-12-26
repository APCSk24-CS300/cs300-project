"use client";

import { useLocale, useTranslations } from "next-intl";
import { Panel, percent, usd } from "@/features/admin-ai/components/console";
import { cn } from "@/libs/cn";
import type { UsageSummary } from "@/features/admin-ai/types/admin-ai";

/** This month's spend at the same daily rate until the month ends (UTC), the simple forecast an operator reads first. */
export function forecastMonthEnd(
  monthCostUsd: number,
  now = new Date(),
): number {
  const day = now.getUTCDate();
  const daysInMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return (monthCostUsd / day) * daysInMonth;
}

/** FR-025: this month's cost against the budget, with the alert threshold marked and the month-end forecast. */
/** Fill color of the budget bar: gold from 75 %, red from 90 %, the same gold the registration capacity bar uses. */
export const BUDGET_WARN_PERCENT = 75;
export const BUDGET_DANGER_PERCENT = 90;
export function budgetTone(percent: number): "ok" | "warn" | "danger" {
  if (percent >= BUDGET_DANGER_PERCENT) return "danger";
  if (percent >= BUDGET_WARN_PERCENT) return "warn";
  return "ok";
}
const TONE_FILL = {
  ok: "bg-primary",
  warn: "bg-accent-gold",
  danger: "bg-danger",
} as const;

export function BudgetPanel({
  summary,
  alertPercent,
}: {
  summary: UsageSummary;
  alertPercent?: number;
}) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const used = Math.min(100, Math.max(0, summary.budgetUsedPercent));
  const forecast = forecastMonthEnd(summary.monthCostUsd);
  const forecastOver = summary.budgetUsd > 0 && forecast > summary.budgetUsd;
  const tokens = summary.inputTokens + summary.outputTokens;
  const tone = budgetTone(summary.budgetUsedPercent);
  return (
    <Panel id="ai-budget" title={t("budgetTitle")}>
      <p className="flex items-baseline gap-2 tabular-nums">
        <span className="text-[1.75rem] font-semibold leading-none text-heading">
          {usd(summary.monthCostUsd, locale)}
        </span>
        <span className="text-[0.875rem] text-text-muted">
          / {usd(summary.budgetUsd, locale)}
        </span>
      </p>
      <p id="ai-budget-label" className="sr-only">
        {t("budget", {
          cost: usd(summary.monthCostUsd, locale),
          budget: usd(summary.budgetUsd, locale),
        })}
      </p>
      <div className="mt-4 flex items-center gap-3">
        <div className="relative flex-1">
          <div
            role="meter"
            aria-labelledby="ai-budget-label"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(used)}
            aria-valuetext={t("budgetPercent", {
              percent: summary.budgetUsedPercent,
            })}
            className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted"
          >
            <div
              className={cn(
                "h-full rounded-full transition-[width,background-color]",
                TONE_FILL[tone],
              )}
              style={{ width: `${used}%` }}
            />
          </div>
          {alertPercent !== undefined ? (
            <span
              aria-hidden="true"
              className="absolute -top-1 h-[1.125rem] w-0.5 rounded bg-warning"
              style={{ left: `calc(${Math.min(100, alertPercent)}% - 1px)` }}
            />
          ) : null}
        </div>
        <span
          aria-hidden="true"
          className={cn(
            "shrink-0 text-[0.875rem] font-semibold tabular-nums",
            tone === "danger"
              ? "text-danger"
              : tone === "warn"
                ? "text-accent-gold-strong"
                : "text-heading",
          )}
        >
          {percent(summary.budgetUsedPercent, locale)}
        </span>
      </div>
      <dl className="mb-4 mt-3 text-[0.75rem]">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-text-muted">{t("budgetForecast")}</dt>
          <dd
            className={cn(
              "text-[0.9375rem] font-semibold tabular-nums",
              forecastOver ? "text-warning" : "text-heading",
            )}
          >
            {usd(forecast, locale)}
          </dd>
        </div>
      </dl>
      {forecastOver ? (
        <p className="mt-2 text-[0.75rem] font-semibold text-warning">
          {t("budgetOver")}
        </p>
      ) : null}
      <dl className="mt-auto grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-divider bg-divider pt-0 text-[0.75rem]">
        {[
          {
            label: t("costPerRequest"),
            value:
              summary.requests > 0
                ? usd(summary.costUsd / summary.requests, locale)
                : "—",
          },
          {
            label: t("costPerMillion"),
            value:
              tokens > 0
                ? usd((summary.costUsd / tokens) * 1_000_000, locale)
                : "—",
          },
        ].map((row) => (
          <div
            key={row.label}
            className="flex flex-col gap-0.5 bg-surface px-3 py-2"
          >
            <dt className="text-text-muted">{row.label}</dt>
            <dd className="mt-auto pt-1 text-[0.9375rem] font-semibold tabular-nums text-heading">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
