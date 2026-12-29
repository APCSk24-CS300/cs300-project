"use client";

import { useLocale, useTranslations } from "next-intl";
import { Panel, compact, percent } from "@/features/admin-ai/components/console";
import { cn } from "@/libs/cn";
import type { SeriesPoint, TopUser } from "@/features/admin-ai/types/admin-ai";

type Group = "topics" | "outcomes";

/** One color per kind of ending: answered, refused or blocked, held back by a limit, or anything else. */
const OUTCOME_TONE: Record<string, string> = {
  answered: "bg-primary",
  refused_off_topic: "bg-danger", blocked_input: "bg-danger", blocked_output: "bg-danger",
  quota_exceeded: "bg-warning", budget_exceeded: "bg-warning", cooldown: "bg-warning", busy: "bg-warning",
};
const toneOf = (key: string) => OUTCOME_TONE[key] ?? "bg-neutral-status";

/**
 * FR-025: how questions ended (one stacked bar and its legend), what users ask about (bars by share), and who asks most.
 * Every figure is also text in a table. Topic and outcome keys from the server are shown by name; a key with no name yet
 * falls back to the key, spaced out.
 */
export function TopicBreakdown({ topics, outcomes, topUsers }: { topics: SeriesPoint[]; outcomes: SeriesPoint[]; topUsers: TopUser[] }) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const n = (v: number) => v.toLocaleString(locale);
  const name = (group: Group, key: string) => {
    const id = `${group}.${key}` as Parameters<typeof t>[0];
    return t.has(id) ? t(id) : key.replaceAll("_", " ");
  };
  const sorted = (rows: SeriesPoint[]) => [...rows].sort((a, b) => b.requests - a.requests);
  const total = (rows: SeriesPoint[]) => Math.max(1, rows.reduce((s, r) => s + r.requests, 0));
  const empty = <p className="text-[0.9375rem] text-text-muted">{t("noData")}</p>;
  const th = "whitespace-nowrap pb-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-text-muted";

  const outcomeRows = sorted(outcomes);
  const outcomeTotal = total(outcomes);
  const topicRows = sorted(topics);
  const topicTotal = total(topics);
  const topicMax = Math.max(1, ...topics.map((r) => r.requests));

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel id="ai-outcomes" title={t("outcomesTitle")}>
        {outcomeRows.length === 0 ? empty : (
          <>
            <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
              {outcomeRows.map((r) => <div key={r.key} className={toneOf(r.key)} style={{ width: `${(r.requests / outcomeTotal) * 100}%` }} />)}
            </div>
            <table className="mt-3 w-full text-[0.8125rem]">
              <thead><tr className="text-left"><th scope="col" className={th}>{t("outcome")}</th><th scope="col" className={cn(th, "pl-3 text-right")}>{t("requests")}</th><th scope="col" className={cn(th, "pl-3 text-right")}>{t("share")}</th></tr></thead>
              <tbody>
                {outcomeRows.map((r) => (
                  <tr key={r.key} className="border-t border-divider/60">
                    <td className="py-1.5"><span className="flex items-center gap-2"><span aria-hidden="true" className={cn("size-2 shrink-0 rounded-sm", toneOf(r.key))} />{name("outcomes", r.key)}</span></td>
                    <td className="text-right tabular-nums">{n(r.requests)}</td>
                    <td className="text-right tabular-nums text-text-muted">{percent((r.requests / outcomeTotal) * 100, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Panel>

      <Panel id="ai-topics" title={t("topicsTitle")}>
        {topicRows.length === 0 ? empty : (
          <table className="w-full text-[0.8125rem]">
            <thead><tr className="text-left"><th scope="col" className={th}>{t("topic")}</th><th scope="col" className={cn(th, "pl-3 text-right")}>{t("requests")}</th><th scope="col" className={cn(th, "pl-3 text-right")}>{t("blocked")}</th></tr></thead>
            <tbody>
              {topicRows.map((r) => (
                <tr key={r.key} className="border-t border-divider/60 align-top">
                  <td className="py-1.5 pr-3">
                    <span className="block">{name("topics", r.key)}</span>
                    <span aria-hidden="true" className="mt-1 block h-1 overflow-hidden rounded-full bg-surface-muted">
                      <span className={cn("block h-full rounded-full", r.blocked >= r.requests && r.requests > 0 ? "bg-danger" : "bg-primary")} style={{ width: `${(r.requests / topicMax) * 100}%` }} />
                    </span>
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{n(r.requests)}<span className="block text-[0.6875rem] text-text-muted">{percent((r.requests / topicTotal) * 100, locale)}</span></td>
                  <td className={cn("py-1.5 text-right tabular-nums", r.blocked > 0 ? "text-danger" : "text-text-muted")}>{n(r.blocked)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Panel id="ai-top-users" title={t("topUsersTitle")}>
        {topUsers.length === 0 ? empty : (
          <table className="w-full text-[0.8125rem]">
            <thead><tr className="text-left"><th scope="col" className={th}>{t("user")}</th><th scope="col" className={cn(th, "pl-3 text-right")}>{t("requests")}</th><th scope="col" className={cn(th, "pl-3 text-right")}>{t("tokens")}</th></tr></thead>
            <tbody>
              {topUsers.map((u) => (
                <tr key={u.userId} className="border-t border-divider/60 align-top">
                  <td className="py-1.5 pr-3">
                    <span className="block truncate">{u.fullName ?? u.userId}</span>
                    <span className="font-mono text-[0.6875rem] text-text-muted">{u.userId}</span>
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    {n(u.requests)}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    {compact(u.units, locale)}
                    {u.blocked > 0 ? <span className="block text-[0.6875rem] text-danger">{t("blockedCount", { n: n(u.blocked) })}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
