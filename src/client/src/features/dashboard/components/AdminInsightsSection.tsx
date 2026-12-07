"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { ArrowRightIcon } from "@/components/icons/ArrowRightIcon";
import { NavItemIcon } from "@/components/icons/NavIcons";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ROLE_LABEL } from "@/libs/roles";
import { useAdminDashboardData } from "@/features/dashboard/hooks/useAdminDashboardData";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

/**
 * Live University Administration KPIs, Role Distribution, and Recent Accounts
 * powered by existing admin-users endpoints.
 */
export function AdminInsightsSection() {
  const t = useTranslations("dashboard.insights");
  const tRoot = useTranslations();
  const { status, data, retry } = useAdminDashboardData(true);

  if (status === "error") {
    return (
      <section aria-labelledby="admin-insights-heading" className="rounded-2xl border border-divider bg-surface p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="admin-insights-heading" className="text-base font-semibold text-heading">
              {t("title")}
            </h2>
            <p className="mt-0.5 text-sm text-text-muted">
              {t("failed")}
            </p>
          </div>
          <Button variant="ghost" size="sm" className="border border-divider" onClick={retry}>
            {t("retry")}
          </Button>
        </div>
      </section>
    );
  }

  const loading = status === "loading" || !data;

  const kpis = [
    {
      id: "users",
      label: t("totalAccounts"),
      value: data?.totalUsers,
      hint: t("totalHint"),
      tone: "bg-info-surface text-primary",
    },
    {
      id: "profile",
      label: t("students"),
      value: data?.studentCount,
      hint: t("studentsHint"),
      tone: "bg-primary/10 text-primary",
    },
    {
      id: "activities",
      label: t("managers"),
      value: data?.managerCount,
      hint: t("managersHint"),
      tone: "bg-accent-gold/15 text-accent-gold-strong",
    },
    {
      id: "services",
      label: t("faculties"),
      value: data?.facultiesCount,
      hint: t("facultiesHint"),
      tone: "bg-success/10 text-success",
    },
  ];

  const roleTotal = data ? data.studentCount + data.managerCount + data.adminCount : 0;
  const studentPct = data ? pct(data.studentCount, roleTotal) : 0;
  const managerPct = data ? pct(data.managerCount, roleTotal) : 0;
  const adminPct = data ? Math.max(0, 100 - studentPct - managerPct) : 0;

  return (
    <section aria-labelledby="admin-insights-heading" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="admin-insights-heading" className="text-xl font-semibold text-heading">
            {t("title")}
          </h2>
          <p className="mt-0.5 text-sm text-text-muted">{t("snapshot")}</p>
        </div>
        <Link
          href="/admin/users"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:text-primary-dark"
        >
          <span>{t("openDirectory")}</span>
          <ArrowRightIcon className="size-4" />
        </Link>
      </div>

      {/* KPI Row */}
      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.id}
            className="lift flex flex-col justify-between gap-3 rounded-card border border-divider bg-surface p-5 shadow-card"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[0.8125rem] font-semibold uppercase tracking-wider text-text-muted">{kpi.label}</span>
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${kpi.tone}`}>
                <NavItemIcon id={kpi.id} className="size-4.5" />
              </span>
            </div>
            <div>
              {loading ? (
                <Skeleton className="h-9 w-16" />
              ) : (
                <p className="text-3xl font-bold tracking-tight text-heading tabular-nums">{kpi.value}</p>
              )}
              <p className="mt-1 text-sm text-text-muted">{kpi.hint}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Analytics + Recent Accounts */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Recent Accounts (7 cols) */}
        <div className="flex flex-col rounded-2xl border border-divider bg-surface shadow-xs lg:col-span-7">
          <div className="flex items-center justify-between gap-3 border-b border-divider px-5 py-4">
            <div>
              <h3 className="text-base font-semibold text-heading sm:text-[1.0625rem]">{t("recentTitle")}</h3>
              <p className="text-sm text-text-muted">{t("recentSubtitle")}</p>
            </div>
            <Link
              href="/admin/users"
              className="text-sm font-semibold text-primary hover:underline"
            >
              {t("viewAll")}
            </Link>
          </div>
          {loading ? (
            <div className="flex flex-col gap-3 p-5">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-11 w-full" />
              ))}
            </div>
          ) : data.recentUsers.length === 0 ? (
            <div className="p-6 text-center text-[0.9375rem] text-text-muted">{t("noAccounts")}</div>
          ) : (
            <div className="divide-y divide-divider">
              {data.recentUsers.map((account) => (
                <div
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface-muted/40"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.9375rem] font-semibold text-heading">{account.fullName}</p>
                    <p className="truncate text-sm text-text-muted">{account.email}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
                    <span className="whitespace-nowrap rounded-pill bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-heading">
                      {account.role ? tRoot(ROLE_LABEL[account.role]) : t("unassigned")}
                    </span>
                    <StatusBadge status={account.status} className="whitespace-nowrap" />
                    <span className="hidden whitespace-nowrap text-right text-[0.8125rem] text-text-muted tabular-nums sm:inline">
                      {dateFormat.format(account.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Role Distribution (5 cols) */}
        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-divider bg-surface p-5 shadow-xs lg:col-span-5">
          <div>
            <h3 className="text-base font-semibold text-heading sm:text-[1.0625rem]">{t("distributionTitle")}</h3>
            <p className="mt-0.5 text-sm text-text-muted">{t("distributionSubtitle")}</p>

            {loading ? (
              <div className="mt-5 flex flex-col gap-3">
                <Skeleton className="h-3.5 w-full rounded-pill" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-5 w-2/3" />
              </div>
            ) : (
              <>
                <div
                  aria-label={t("distributionBar")}
                  className="mt-5 flex h-3.5 w-full overflow-hidden rounded-pill bg-surface-muted"
                >
                  {studentPct > 0 ? (
                    <div
                      style={{ width: `${studentPct}%` }}
                      className="bg-primary transition-all"
                      title={t("studentCount", { count: String(data.studentCount) })}
                    />
                  ) : null}
                  {managerPct > 0 ? (
                    <div
                      style={{ width: `${managerPct}%` }}
                      className="bg-accent-gold transition-all"
                      title={t("managerCount", { count: String(data.managerCount) })}
                    />
                  ) : null}
                  {adminPct > 0 ? (
                    <div
                      style={{ width: `${adminPct}%` }}
                      className="bg-heading transition-all"
                      title={t("adminCount", { count: String(data.adminCount) })}
                    />
                  ) : null}
                </div>

                <ul className="mt-5 flex flex-col gap-3 text-[0.9375rem]">
                  <li className="flex items-center justify-between">
                    <span className="flex items-center gap-2.5 text-heading">
                      <span aria-hidden="true" className="size-2.5 rounded-full bg-primary" />
                      <span>{t("students")}</span>
                    </span>
                    <span className="font-semibold text-heading tabular-nums">
                      {data.studentCount} <span className="text-sm font-normal text-text-muted">({studentPct}%)</span>
                    </span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="flex items-center gap-2.5 text-heading">
                      <span aria-hidden="true" className="size-2.5 rounded-full bg-accent-gold" />
                      <span>{t("managersShort")}</span>
                    </span>
                    <span className="font-semibold text-heading tabular-nums">
                      {data.managerCount} <span className="text-sm font-normal text-text-muted">({managerPct}%)</span>
                    </span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="flex items-center gap-2.5 text-heading">
                      <span aria-hidden="true" className="size-2.5 rounded-full bg-heading" />
                      <span>{t("administratorsShort")}</span>
                    </span>
                    <span className="font-semibold text-heading tabular-nums">
                      {data.adminCount} <span className="text-sm font-normal text-text-muted">({adminPct}%)</span>
                    </span>
                  </li>
                </ul>
              </>
            )}
          </div>

          <div className="border-t border-divider pt-4">
            <p className="text-sm text-text-muted">
              {t("footnote")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
