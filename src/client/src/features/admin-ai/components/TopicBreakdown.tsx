"use client";

import { useLocale, useTranslations } from "next-intl";
import type { SeriesPoint, TopUser } from "@/features/admin-ai/types/admin-ai";

/**
 * FR-025: what users ask about, how questions ended, and who asks most. Tables, so every figure is readable as text.
 * Topic and outcome keys from the server are shown by name; a key with no name yet falls back to the key, spaced out.
 */
export function TopicBreakdown({ topics, outcomes, topUsers }: { topics: SeriesPoint[]; outcomes: SeriesPoint[]; topUsers: TopUser[] }) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const n = (v: number) => v.toLocaleString(locale);
  const name = (group: "topics" | "outcomes", key: string) => {
    const id = `${group}.${key}` as Parameters<typeof t>[0];
    return t.has(id) ? t(id) : key.replaceAll("_", " ");
  };
  const table = (id: string, title: string, keyHeader: string, group: "topics" | "outcomes", rows: SeriesPoint[]) => (
    <section aria-labelledby={id} className="rounded-2xl border border-divider bg-surface p-4 shadow-xs">
      <h2 id={id} className="text-lg font-semibold text-heading">{title}</h2>
      {rows.length === 0 ? <p className="mt-2 text-[0.9375rem] text-text-muted">{t("noData")}</p> : (
        <table className="mt-2 w-full text-[0.875rem]">
          <thead><tr className="text-left text-text-muted"><th scope="col">{keyHeader}</th><th scope="col" className="text-right">{t("requests")}</th><th scope="col" className="text-right">{t("blocked")}</th></tr></thead>
          <tbody>
            {[...rows].sort((a, b) => b.requests - a.requests).map((r) => (
              <tr key={r.key} className="border-t border-divider/60"><td className="py-1.5">{name(group, r.key)}</td><td className="text-right tabular-nums">{n(r.requests)}</td><td className="text-right tabular-nums">{n(r.blocked)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {table("ai-topics", t("topicsTitle"), t("topic"), "topics", topics)}
      {table("ai-outcomes", t("outcomesTitle"), t("outcome"), "outcomes", outcomes)}
      <section aria-labelledby="ai-top-users" className="rounded-2xl border border-divider bg-surface p-4 shadow-xs">
        <h2 id="ai-top-users" className="text-lg font-semibold text-heading">{t("topUsersTitle")}</h2>
        {topUsers.length === 0 ? <p className="mt-2 text-[0.9375rem] text-text-muted">{t("noData")}</p> : (
          <table className="mt-2 w-full text-[0.875rem]">
            <thead><tr className="text-left text-text-muted"><th scope="col">{t("user")}</th><th scope="col" className="text-right">{t("requests")}</th><th scope="col" className="text-right">{t("blocked")}</th></tr></thead>
            <tbody>
              {topUsers.map((u) => (
                <tr key={u.userId} className="border-t border-divider/60">
                  <td className="py-1.5"><span className="block">{u.fullName ?? u.userId}</span><span className="font-mono text-[0.75rem] text-text-muted">{u.userId}</span></td>
                  <td className="text-right tabular-nums">{n(u.requests)}</td><td className="text-right tabular-nums">{n(u.blocked)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
