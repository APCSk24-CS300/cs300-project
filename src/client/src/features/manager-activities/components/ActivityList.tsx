"use client";

import Link from "next/link";
import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextInput } from "@/components/ui/TextInput";
import { toUserMessage } from "@/libs/error-messages";
import { useActivityList } from "@/features/manager-activities/hooks/useManagerActivities";
import { seats, vnDateTime } from "@/features/manager-activities/mappers/format";
import { STATUS_LABEL, type ActivityStatus, type ManagerActivitySummary } from "@/features/manager-activities/types/manager-activities";

const STATUS_OPTIONS = (Object.keys(STATUS_LABEL) as ActivityStatus[]).map((value) => ({ value, label: STATUS_LABEL[value] }));

/** Manage Activities (UC-18 steps 1 and 7): the activities of the manager's organizations, with loading, empty, error and forbidden states. */
export function ActivityList() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ActivityStatus | "">("");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const list = useActivityList({ page, limit: 10, status, q: search });

  if (list.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;

  const columns: Column<ManagerActivitySummary>[] = [
    {
      key: "title",
      header: "Activity",
      cell: (a) => (
        <Link href={`/manager/activities/${encodeURIComponent(a.activityId)}`} className="font-semibold text-primary hover:underline">
          {a.title}
        </Link>
      ),
    },
    { key: "organization", header: "Organization", cell: (a) => a.organizationName },
    { key: "status", header: "Status", className: "whitespace-nowrap", cell: (a) => <StatusBadge status={a.status} /> },
    { key: "starts", header: "First session", className: "whitespace-nowrap", cell: (a) => vnDateTime(a.startsAt) },
    { key: "seats", header: "Confirmed / capacity", className: "whitespace-nowrap tabular-nums", cell: (a) => seats(a.confirmedCount, a.capacity) },
    { key: "access", header: "Your access", className: "whitespace-nowrap", cell: (a) => (a.canManage ? "You manage this" : "View only") },
  ];

  const filtered = status !== "" || search !== "";
  const data = list.data;

  return (
    <section aria-label="Activities" className="flex flex-col gap-4">
      <form
        role="search"
        aria-label="Filter activities"
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setSearch(typed.trim());
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium text-heading">
          Search by title
          <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} className="h-10 w-64" maxLength={100} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-heading">
          Status
          <Select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value as ActivityStatus | "");
            }}
            options={STATUS_OPTIONS}
            placeholder="All statuses"
            className="h-10 w-48"
          />
        </label>
        <Button type="submit" variant="outline" size="sm">
          Search
        </Button>
      </form>
      <DataTable
        caption="Activities"
        columns={columns}
        rows={data?.items ?? []}
        rowKey={(a) => a.activityId}
        loading={list.status === "loading"}
        error={
          list.status === "error" ? (
            <ErrorState className="min-h-0 border-0" title="The activities could not be loaded" description={toUserMessage(list.error, "load")} onRetry={list.retry} />
          ) : undefined
        }
        empty={
          <EmptyState
            className="min-h-0 border-0"
            title={filtered ? "No activities match" : "No activities yet"}
            description={filtered ? "Change the filters to see more." : "Create the first activity for your organization."}
            action={filtered ? undefined : <Button href="/manager/activities/new">Create activity</Button>}
          />
        }
      />
      {data && data.totalPages > 1 ? <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} /> : null}
    </section>
  );
}
