"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ArrowsClockwiseIcon, TrashIcon } from "@phosphor-icons/react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { ActionToast } from "@/components/ui/ActionToast";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { Select } from "@/components/ui/Select";
import { inputClasses } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { INTL_TAG, type Locale } from "@/i18n/config";
import { msg } from "@/i18n/message";
import { isApiError } from "@/libs/api-client";
import { cn } from "@/libs/cn";
import { toUserMessage } from "@/libs/error-messages";
import { KnowledgeUploadDialog, type UploadOutcome } from "@/features/admin-ai-knowledge/components/KnowledgeUploadDialog";
import { adminAiKnowledgeService, type AdminAiKnowledgeService } from "@/features/admin-ai-knowledge/services/admin-ai-knowledge.service";
import {
  KNOWLEDGE_AUDIENCES,
  KNOWLEDGE_REASON_MAX,
  KNOWLEDGE_TYPES,
  isBuiltInSource,
  type KnowledgeFilters,
  type KnowledgeSource,
  type KnowledgeType,
} from "@/features/admin-ai-knowledge/types/admin-ai-knowledge";

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};
const DAY_OPTIONS: Intl.DateTimeFormatOptions = { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" };
const format = (iso: string, locale: Locale, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(INTL_TAG[locale], options).format(new Date(iso));

const DEFAULT_FILTERS: KnowledgeFilters = { sourceType: "", flaggedOnly: false };
const isKnowledgeType = (value: string): value is KnowledgeType => (KNOWLEDGE_TYPES as readonly string[]).includes(value);

/**
 * FR-037, T076: the documents the assistant answers from (procedures, FAQ, hosting rules and the venue list), with
 * upload, replace and remove. Hosting rules and venues feed the manager tools. Document text is shown only as text.
 */
export function KnowledgeManager({ service = adminAiKnowledgeService }: { service?: AdminAiKnowledgeService }) {
  const t = useTranslations("adminAiKnowledge");
  const locale = useLocale() as Locale;
  const [filters, setFilters] = useState<KnowledgeFilters>(DEFAULT_FILTERS);
  const [uploading, setUploading] = useState<{ replacing: KnowledgeSource | null } | null>(null);
  const [removing, setRemoving] = useState<KnowledgeSource | null>(null);
  const [toast, setToast] = useState("");
  const [warning, setWarning] = useState("");
  const resource = useAsyncResource(() => service.list(filters), [filters]);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;

  const typeLabel = (type: string) => (isKnowledgeType(type) ? t(`types.${type}`) : type);
  const audienceLabel = (audience: string) =>
    (KNOWLEDGE_AUDIENCES as readonly string[]).includes(audience) ? t(`audiences.${audience as (typeof KNOWLEDGE_AUDIENCES)[number]}`) : audience;

  const onUploaded = (outcome: UploadOutcome) => {
    if (outcome.kind === "partial") {
      // Some pieces are live already: show them, keep the dialog open with its error.
      resource.retry();
      return;
    }
    setUploading(null);
    setToast(t("uploaded", { chunks: outcome.result.chunks }));
    setWarning(outcome.result.flaggedChunks > 0 ? t("uploadedFlagged", { count: outcome.result.flaggedChunks }) : "");
    resource.retry();
  };

  const columns: Column<KnowledgeSource>[] = [
    {
      key: "title",
      header: msg("adminAiKnowledge.titleLabel"),
      cell: (s) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="max-w-md break-words font-medium text-heading">{s.title || "—"}</span>
          <span className="break-all font-mono text-xs text-text-muted">{s.sourceId}</span>
        </div>
      ),
    },
    { key: "type", header: msg("adminAiKnowledge.type"), className: "whitespace-nowrap", cell: (s) => typeLabel(s.sourceType) },
    {
      key: "audience",
      header: msg("adminAiKnowledge.audience"),
      className: "whitespace-nowrap",
      cell: (s) => (
        <span className="flex flex-col">
          <span>{audienceLabel(s.audience)}</span>
          {s.facultyIds?.length ? <span className="text-xs text-text-muted">{t("onlyFaculties", { list: s.facultyIds.join(", ") })}</span> : null}
        </span>
      ),
    },
    {
      key: "pieces",
      header: msg("adminAiKnowledge.pieces"),
      className: "whitespace-nowrap tabular-nums",
      cell: (s) => (
        <span className="flex flex-col gap-0.5">
          <span>{s.chunks}</span>
          {s.flaggedChunks > 0 ? <Badge tone="warning" withDot>{t("flaggedCount", { count: s.flaggedChunks })}</Badge> : null}
        </span>
      ),
    },
    {
      key: "updated",
      header: msg("adminAiKnowledge.updated"),
      className: "whitespace-nowrap tabular-nums text-text-muted",
      cell: (s) => (
        <span className="flex flex-col">
          <span>{format(s.updatedAt, locale, TIME_OPTIONS)}</span>
          {s.validUntil ? <span className="text-xs">{t("validUntilValue", { date: format(s.validUntil, locale, DAY_OPTIONS) })}</span> : null}
        </span>
      ),
    },
    {
      key: "actions",
      header: <span className="sr-only">{t("actions")}</span>,
      cell: (s) =>
        isBuiltInSource(s) ? (
          <Badge tone="neutral">{t("builtIn")}</Badge>
        ) : (
          <div className="flex flex-wrap gap-2">
            <IconButton size="sm" variant="outline" icon={ArrowsClockwiseIcon} label={t("replaceNamed", { title: s.title || s.sourceId })} onClick={() => setUploading({ replacing: s })} />
            <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={t("removeNamed", { title: s.title || s.sourceId })} onClick={() => setRemoving(s)} />
          </div>
        ),
    },
  ];

  const rows = resource.data ?? [];
  const filtered = filters.sourceType !== "" || filters.flaggedOnly;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-2xl border border-divider bg-surface p-4 shadow-xs sm:flex-row sm:items-end sm:justify-between">
        <div className="grid gap-4 sm:grid-cols-[minmax(12rem,1fr)_auto] sm:items-end" role="group" aria-label={t("filters")}>
          <FormField label={t("type")} size="comfortable" hideRequirementBadge>
            <Select
              value={filters.sourceType}
              placeholder={t("allTypes")}
              onChange={(event) => {
                const value = event.target.value;
                setFilters({ ...filters, sourceType: isKnowledgeType(value) ? value : "" });
              }}
              options={KNOWLEDGE_TYPES.map((type) => ({ value: type, label: t(`types.${type}`) }))}
            />
          </FormField>
          <label className="flex h-12 items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={filters.flaggedOnly}
              onChange={(event) => setFilters({ ...filters, flaggedOnly: event.target.checked })}
            />
            {t("flaggedOnly")}
          </label>
        </div>
        <Button onClick={() => setUploading({ replacing: null })}>{t("uploadButton")}</Button>
      </div>
      {warning ? <Alert variant="warning">{warning}</Alert> : null}
      <DataTable
        caption={t("caption")}
        columns={columns}
        rows={rows}
        rowKey={(s) => `${s.sourceType}/${s.sourceId}`}
        loading={resource.status === "loading"}
        error={
          resource.status === "error" ? (
            <ErrorState className="min-h-0 border-0" title={t("loadFailed")} description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />
          ) : undefined
        }
        empty={
          <EmptyState
            className="min-h-0 border-0"
            title={filtered ? t("noMatch") : t("empty")}
            description={filtered ? t("noMatchHint") : t("emptyHint")}
          />
        }
      />
      <KnowledgeUploadDialog
        open={uploading !== null}
        replacing={uploading?.replacing ?? null}
        service={service}
        onClose={() => setUploading(null)}
        onUploaded={onUploaded}
      />
      <RemoveDialog
        source={removing}
        service={service}
        onCancel={() => setRemoving(null)}
        onRemoved={(gone) => {
          setRemoving(null);
          setToast(gone ? t("removed") : t("alreadyRemoved"));
          resource.retry();
        }}
      />
      <ActionToast message={toast} onDismiss={() => setToast("")} />
    </div>
  );
}

/** Asks for a reason before the source stops being used (one AuditLog row). */
function RemoveDialog({ source, service, onCancel, onRemoved }: {
  source: KnowledgeSource | null;
  service: AdminAiKnowledgeService;
  onCancel: () => void;
  onRemoved: (gone: boolean) => void;
}) {
  const t = useTranslations("adminAiKnowledge");
  const [reason, setReason] = useState("");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);

  const close = () => {
    setReason("");
    setFailed("");
    onCancel();
  };

  const confirm = async () => {
    if (!source || !reason.trim()) return;
    setBusy(true);
    setFailed("");
    try {
      await service.remove(source.sourceType, source.sourceId, reason.trim());
      setReason("");
      onRemoved(true);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        setReason("");
        onRemoved(false);
      } else {
        setFailed(toUserMessage(error, "load"));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={source !== null}
      title={t("removeTitle", { title: source?.title || source?.sourceId || "" })}
      confirmLabel={t("removeConfirm")}
      confirmVariant="danger"
      confirmDisabled={busy || !reason.trim()}
      cancelLabel={t("cancel")}
      onConfirm={() => void confirm()}
      onCancel={close}
    >
      <p>{t("removeBody")}</p>
      <div className="mt-4">
        <FormField label={t("reason")} hint={t("reasonHint")} required hideRequirementBadge>
          <textarea
            rows={2}
            maxLength={KNOWLEDGE_REASON_MAX}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className={cn(inputClasses, "h-auto resize-y py-2.5 leading-6")}
          />
        </FormField>
      </div>
      {failed ? <Alert variant="error" className="mt-3">{failed}</Alert> : null}
    </ConfirmDialog>
  );
}
