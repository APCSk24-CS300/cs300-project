"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { EyeIcon } from "@phosphor-icons/react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { ActionToast } from "@/components/ui/ActionToast";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { msg } from "@/i18n/message";
import { toUserMessage } from "@/libs/error-messages";
import { AiFlagDialog, categoryLabel, formatFlagTime, type ReviewResult } from "@/features/admin-ai-flags/components/AiFlagDialog";
import { adminAiFlagService, type AdminAiFlagService } from "@/features/admin-ai-flags/services/admin-ai-flags.service";
import {
  DEFAULT_FLAG_FILTERS,
  FLAG_SEVERITIES,
  FLAG_STATUSES,
  type FlagFilters,
  type FlagPage,
  type FlagSeverity,
  type FlagSummary,
} from "@/features/admin-ai-flags/types/admin-ai-flags";

/** FR-033: the queue of flagged AI requests, newest first, with status and severity filters. */
export function AiFlagQueue({ service = adminAiFlagService }: { service?: AdminAiFlagService }) {
  const t = useTranslations("adminAiFlags");
  const locale = useLocale();
  const [filters, setFilters] = useState<FlagFilters>(DEFAULT_FLAG_FILTERS);
  const [draft, setDraft] = useState<FlagFilters>(DEFAULT_FLAG_FILTERS);
  const [selected, setSelected] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const resource = useAsyncResource<FlagPage>(() => service.listFlags(filters), [filters]);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;

  const onReviewed = (result: ReviewResult) => {
    setSelected(null);
    setToast(result === "done" ? t("reviewDone") : t("reviewConflict"));
    resource.retry();
  };

  const columns: Column<FlagSummary>[] = [
    { key: "when", header: msg("adminAiFlags.when"), className: "whitespace-nowrap tabular-nums text-text-muted", cell: (f) => formatFlagTime(f.createdAt, locale) },
    { key: "category", header: msg("adminAiFlags.category"), className: "whitespace-nowrap", cell: (f) => categoryLabel(t, f.category) },
    { key: "severity", header: msg("adminAiFlags.severity"), className: "whitespace-nowrap", cell: (f) => t(`severityOptions.${f.severity}`) },
    { key: "status", header: msg("adminAiFlags.status"), className: "whitespace-nowrap", cell: (f) => t(`statusOptions.${f.status}`) },
    { key: "question", header: msg("adminAiFlags.question"), cell: (f) => <span className="line-clamp-2 max-w-md break-words">{f.redactedPrompt || "—"}</span> },
    { key: "user", header: msg("adminAiFlags.user"), className: "whitespace-nowrap font-mono text-[0.8125rem]", cell: (f) => f.userId ?? "—" },
    {
      key: "open",
      header: <span className="sr-only">{t("open")}</span>,
      cell: (f) => (
        <IconButton size="sm" variant="outline" icon={EyeIcon} label={`${t("open")} ${t("detailTitle", { id: f.flagId })}`} onClick={() => setSelected(f.flagId)} />
      ),
    },
  ];

  const page = resource.data;
  const filtered = filters.status !== "open" || filters.severity !== "";

  return (
    <div className="flex flex-col gap-4">
      <form
        role="search"
        aria-label={t("filters")}
        onSubmit={(event) => {
          event.preventDefault();
          setFilters({ ...draft, page: 1 });
        }}
        className="grid gap-4 rounded-2xl border border-divider bg-surface p-4 shadow-xs sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <FormField label={t("status")} size="comfortable" hideRequirementBadge>
          <Select
            value={draft.status}
            onChange={(e) => setDraft({ ...draft, status: e.target.value as FlagFilters["status"] })}
            options={[...FLAG_STATUSES, "all" as const].map((s) => ({ value: s, label: t(`statusOptions.${s}`) }))}
          />
        </FormField>
        <FormField label={t("severity")} size="comfortable" hideRequirementBadge>
          <Select
            value={draft.severity}
            placeholder={t("anySeverity")}
            onChange={(e) => setDraft({ ...draft, severity: e.target.value as FlagSeverity | "" })}
            options={FLAG_SEVERITIES.map((s) => ({ value: s, label: t(`severityOptions.${s}`) }))}
          />
        </FormField>
        <Button type="submit">{t("apply")}</Button>
      </form>
      <DataTable
        caption={t("caption")}
        columns={columns}
        rows={page?.items ?? []}
        rowKey={(f) => f.flagId}
        loading={resource.status === "loading"}
        error={
          resource.status === "error" ? (
            <ErrorState className="min-h-0 border-0" title={t("loadFailed")} description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />
          ) : undefined
        }
        empty={
          <EmptyState
            className="min-h-0 border-0"
            title={filtered ? t("noMatch") : t("noneOpen")}
            description={filtered ? t("noMatchHint") : t("noneOpenHint")}
          />
        }
      />
      {page && resource.status === "success" && page.totalItems > 0 ? (
        <Pagination page={page.page} totalPages={page.totalPages} onPageChange={(p) => setFilters({ ...filters, page: p })} />
      ) : null}
      <AiFlagDialog flagId={selected} service={service} onClose={() => setSelected(null)} onReviewed={onReviewed} />
      <ActionToast message={toast} onDismiss={() => setToast("")} />
    </div>
  );
}
