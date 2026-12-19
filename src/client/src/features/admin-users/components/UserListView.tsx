"use client";

import { msg } from "@/i18n/message";
import Link from "next/link";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Pagination } from "@/components/ui/Pagination";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toUserMessage } from "@/libs/error-messages";
import { ROLE_LABEL } from "@/libs/roles";
import { useTranslations } from "next-intl";
import { useAccountList } from "@/features/admin-users/hooks/useAccountList";
import type { AccountSummary } from "@/features/admin-users/types/admin-users";
import { UserFilters } from "@/features/admin-users/components/UserFilters";

const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });

function RoleName({ role }: { role: keyof typeof ROLE_LABEL }) {
  const t = useTranslations();
  return t(ROLE_LABEL[role]);
}

const COLUMNS: Column<AccountSummary>[] = [
  {
    key: "name",
    header: msg("adminUsers.list.fullName"),
    cell: (u) => (
      <Link href={`/admin/users/${encodeURIComponent(u.id)}`} className="font-semibold text-heading underline-offset-2 hover:underline">
        {u.fullName}
      </Link>
    ),
  },
  { key: "email", header: msg("adminUsers.list.email"), cell: (u) => <span className="break-all text-text-muted">{u.email}</span> },
  {
    key: "role",
    header: msg("adminUsers.list.role"),
    className: "whitespace-nowrap",
    cell: (u) =>
      u.role ? (
        <span className="inline-flex rounded-pill bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-heading">
          <RoleName role={u.role} />
        </span>
      ) : (
        "—"
      ),
  },
  {
    key: "status",
    header: msg("adminUsers.list.status"),
    className: "whitespace-nowrap",
    cell: (u) => <StatusBadge status={u.status} />,
  },
  {
    key: "created",
    header: msg("adminUsers.list.created"),
    className: "text-right whitespace-nowrap tabular-nums text-text-muted",
    cell: (u) => dateFormat.format(u.createdAt),
  },
];

/** UC-29 steps 1–2 and A1 (FR-028, FR-029). */
export function UserListView() {
  const tCount = useTranslations("adminUsers.list");
  const t = useTranslations("adminUsers.list");
  const list = useAccountList();

  if (list.status === "forbidden") {
    return <ForbiddenView dashboardHref="/admin/dashboard" />;
  }

  const page = list.data;
  const hasFilters = Boolean(list.query.search || list.query.role);

  return (
    <div className="flex flex-col gap-4">
      <UserFilters
        search={list.query.search}
        role={list.query.role}
        onSearchChange={(search) => list.setQuery({ search })}
        onRoleChange={(role) => list.setQuery({ role })}
        onClear={list.clearFilters}
      />
      {page && list.status === "success" && page.totalItems > 0 ? (
        <p className="text-sm font-medium text-text-muted">
          {tCount("showing", { shown: page.items.length, total: page.totalItems })}
        </p>
      ) : null}
      <DataTable
        caption={t("caption")}
        columns={COLUMNS}
        rows={page?.items ?? []}
        rowKey={(u) => u.id}
        loading={list.status === "loading"}
        error={
          list.status === "error" ? (
            <ErrorState className="min-h-0 border-0" title={t("loadFailed")} description={toUserMessage(list.error, "load")} onRetry={list.retry} />
          ) : undefined
        }
        empty={
          <EmptyState
            className="min-h-0 border-0"
            title={hasFilters ? t("noMatch") : t("none")}
            description={hasFilters ? t("tryOther") : undefined}
            action={
              hasFilters ? (
                <Button variant="white" onClick={list.clearFilters}>
                  {tCount("clear")}
                </Button>
              ) : undefined
            }
          />
        }
      />
      {page && list.status === "success" && page.totalItems > 0 ? (
        <Pagination page={page.page} totalPages={page.totalPages} onPageChange={(p) => list.setQuery({ page: p })} />
      ) : null}
    </div>
  );
}
