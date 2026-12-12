"use client";

import { useMessage } from "@/i18n/useMessage";
import { useTranslations, useLocale } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FilterBar } from "@/components/ui/FilterBar";
import { FormField } from "@/components/ui/FormField";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextInput } from "@/components/ui/TextInput";
import { toUserMessage } from "@/libs/error-messages";
import { useActivityList } from "@/features/manager-activities/hooks/useManagerActivities";
import { ScopeSummary } from "@/features/manager-activities/components/ScopeSummary";
import { seats, vnDateTime } from "@/features/manager-activities/mappers/format";
import { STATUS_LABEL, type ActivityStatus, type ManagerActivitySummary } from "@/features/manager-activities/types/manager-activities";

const STATUS_OPTIONS = (Object.keys(STATUS_LABEL) as ActivityStatus[]).map((value) => ({ value, label: STATUS_LABEL[value] }));


/** Manage Activities (UC-18 steps 1 and 7): the activities of the manager's organizations, with loading, empty, error and forbidden states. */
export function ActivityList() {
  const locale = useLocale();
  const t = useTranslations("managerActivities.list");
  const tm = useMessage();
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ActivityStatus | "">("");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [manageable, setManageable] = useState(false);
  const [createdByMe, setCreatedByMe] = useState(false);
  const list = useActivityList({ page, limit: 10, status, q: search, manageable, createdByMe });

  if (list.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;

  const columns: Column<ManagerActivitySummary>[] = [
    {
      key: "title",
      header: t("activity"),
      cell: (a) => (
        <Link href={`/manager/activities/${encodeURIComponent(a.activityId)}`} className="font-semibold text-primary hover:underline">
          {a.title}
        </Link>
      ),
    },
    { key: "organization", header: t("organization"), cell: (a) => a.organizationName },
    { key: "status", header: t("status"), className: "whitespace-nowrap", cell: (a) => <StatusBadge status={a.status} /> },
    { key: "starts", header: t("firstSession"), className: "whitespace-nowrap tabular-nums text-text-muted", cell: (a) => vnDateTime(a.startsAt, locale) },
    { key: "seats", header: t("seats"), className: "text-right whitespace-nowrap tabular-nums", cell: (a) => tm(seats(a.confirmedCount, a.capacity)) },
    { key: "access", header: t("access"), className: "whitespace-nowrap text-text-muted", cell: (a) => (a.canManage ? t("manage") : t("viewOnly")) },
  ];

  const filtered = status !== "" || search !== "" || manageable || createdByMe;
  const tickBox = (label: string, checked: boolean, set: (on: boolean) => void) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-text">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={checked}
        onChange={(e) => {
          setPage(1);
          set(e.target.checked);
        }}
      />
      {label}
    </label>
  );
  const data = list.data;

  return (
    <section aria-label={t("label")} className="flex flex-col gap-4">
      <ScopeSummary />
      <FilterBar className="sm:items-end">
        {/* One column: the tick boxes get their own line, so they never squeeze the search and status fields. */}
        <div className="flex w-full flex-col gap-3">
          <form
            role="search"
            aria-label={t("filter")}
            className="flex w-full flex-col gap-4 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setSearch(typed.trim());
            }}
          >
            <div className="grid flex-1 gap-4 sm:grid-cols-[2fr_1fr]">
              <FormField label={t("searchTitle")} size="comfortable" hideRequirementBadge>
                <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t("searchPlaceholder")} maxLength={100} />
              </FormField>
              <FormField label={t("status")} size="comfortable" hideRequirementBadge>
                <Select
                  value={status}
                  onChange={(e) => {
                    setPage(1);
                    setStatus(e.target.value as ActivityStatus | "");
                  }}
                  options={STATUS_OPTIONS.map((o) => ({ ...o, label: tm(o.label) }))}
                  placeholder={t("allStatuses")}
                />
              </FormField>
            </div>
            <Button type="submit" variant="outline" size="sm" className="shrink-0 self-start sm:self-end">
              {t("search")}
            </Button>
          </form>
          <fieldset className="flex w-full flex-wrap gap-x-6">
            <legend className="sr-only">{t("showOnly")}</legend>
            {tickBox(t("onlyManage"), manageable, setManageable)}
            {tickBox(t("onlyMine"), createdByMe, setCreatedByMe)}
          </fieldset>
        </div>
      </FilterBar>
      <DataTable
        caption={t("label")}
        columns={columns}
        rows={data?.items ?? []}
        rowKey={(a) => a.activityId}
        onRowClick={(a) => router.push(`/manager/activities/${encodeURIComponent(a.activityId)}`)}
        loading={list.status === "loading"}
        error={
          list.status === "error" ? (
            <ErrorState className="min-h-0 border-0" title={t("loadFailed")} description={toUserMessage(list.error, "load")} onRetry={list.retry} />
          ) : undefined
        }
        empty={
          <EmptyState
            className="min-h-0 border-0"
            title={filtered ? t("noMatch") : t("none")}
            description={filtered ? t("changeFilters") : t("createFirst")}
            action={filtered ? undefined : <Button href="/manager/activities/new">{t("create")}</Button>}
          />
        }
      />
      {data && data.totalPages > 1 ? <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} /> : null}
    </section>
  );
}
