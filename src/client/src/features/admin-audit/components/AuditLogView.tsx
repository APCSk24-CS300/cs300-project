"use client";

import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Pagination } from "@/components/ui/Pagination";
import { TextInput } from "@/components/ui/TextInput";
import { toUserMessage } from "@/libs/error-messages";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { AuditEntryDialog, ChangePreview } from "@/features/admin-audit/components/AuditChange";
import { adminAuditService } from "@/features/admin-audit/services/admin-audit.service";
import { EMPTY_AUDIT_FILTERS, type AuditEntry, type AuditFilters, type AuditPage } from "@/features/admin-audit/types/admin-audit";

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const columnsWith = (onMore: (entry: AuditEntry) => void): Column<AuditEntry>[] => [
  { key: "when", header: "When", className: "whitespace-nowrap tabular-nums text-text-muted", cell: (e) => timeFormat.format(e.occurredAt) },
  { key: "who", header: "Who", className: "whitespace-nowrap", cell: (e) => <span className="font-medium text-heading">{e.actorName}</span> },
  { key: "what", header: "What", className: "whitespace-nowrap", cell: (e) => <span className="font-mono text-[0.8125rem]">{e.action}</span> },
  { key: "entity", header: "On", className: "whitespace-nowrap", cell: (e) => `${e.entityType} ${e.entityId}` },
  { key: "reason", header: "Reason", cell: (e) => e.reason || "—" },
  {
    key: "change",
    header: "Before and after",
    cell: (e) => <ChangePreview entry={e} onMore={onMore} />,
  },
];

/** UC-29 and UC-30: read-only audit trail with filters, newest first (BR-ADM-03, FR-031). */
export function AuditLogView() {
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const [draft, setDraft] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const rangeError = draft.from && draft.to && draft.to < draft.from ? "The end date must not be before the start date" : undefined;

  const resource = useAsyncResource<AuditPage>(() => adminAuditService.listAuditLogs(filters), [filters]);
  const hasFilters = Boolean(filters.action || filters.entityType || filters.from || filters.to);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;

  const apply = () => {
    if (rangeError) return;
    setFilters({ ...draft, page: 1 });
  };
  const clear = () => {
    setDraft(EMPTY_AUDIT_FILTERS);
    setFilters(EMPTY_AUDIT_FILTERS);
  };
  const page = resource.data;

  return (
    <div className="flex flex-col gap-4">
      <form
        role="search"
        aria-label="Audit filters"
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
        className="grid gap-4 rounded-2xl border border-divider bg-surface p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-4"
      >
        <FormField label="Action" size="comfortable" hideRequirementBadge hint="For example user.role.update">
          <TextInput value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })} />
        </FormField>
        <FormField label="Entity type" size="comfortable" hideRequirementBadge hint="User or Role">
          <TextInput value={draft.entityType} onChange={(e) => setDraft({ ...draft, entityType: e.target.value })} />
        </FormField>
        <FormField label="From" size="comfortable" hideRequirementBadge>
          <TextInput type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        </FormField>
        <FormField label="To" size="comfortable" hideRequirementBadge error={rangeError}>
          <TextInput type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        </FormField>
        <div className="flex flex-wrap gap-3 sm:col-span-2 lg:col-span-4">
          <Button type="submit" disabled={Boolean(rangeError)}>
            Apply filters
          </Button>
          <Button variant="outline" onClick={clear}>
            Clear filters
          </Button>
        </div>
      </form>
      <DataTable
        caption="Audit trail"
        columns={columnsWith(setSelected)}
        rows={page?.items ?? []}
        rowKey={(e) => e.id}
        loading={resource.status === "loading"}
        error={
          resource.status === "error" ? (
            <ErrorState className="min-h-0 border-0" title="The audit trail could not be loaded" description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />
          ) : undefined
        }
        empty={
          <EmptyState
            className="min-h-0 border-0"
            title={hasFilters ? "No entries match" : "No changes recorded yet"}
            description={hasFilters ? "Try other filters." : "Changes to accounts, roles and configuration appear here."}
          />
        }
      />
      {page && resource.status === "success" && page.totalItems > 0 ? (
        <Pagination page={page.page} totalPages={page.totalPages} onPageChange={(p) => setFilters({ ...filters, page: p })} />
      ) : null}
      <AuditEntryDialog entry={selected} when={selected ? timeFormat.format(selected.occurredAt) : ""} onClose={() => setSelected(null)} />
    </div>
  );
}
