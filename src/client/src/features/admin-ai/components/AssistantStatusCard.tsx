"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormField } from "@/components/ui/FormField";
import { inputClasses } from "@/components/ui/TextInput";
import { cn } from "@/libs/cn";
import { toUserMessage } from "@/libs/error-messages";
import type { AdminAiService } from "@/features/admin-ai/services/admin-ai.service";

const REASON_MAX = 500;

/**
 * FR-026: the console's status bar. Whether the assistant is on, the model, the window and when the figures were read,
 * with refresh; and the switch that turns the assistant off for everyone, which always asks first, naming who is
 * affected, with the audit reason inside the dialog.
 */
export function AssistantStatusCard({ enabled: initial, model, refreshedAt, refreshing = false, onRefresh, service, onSaved }: {
  enabled: boolean;
  model?: string;
  refreshedAt?: Date | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  service: AdminAiService;
  onSaved: (message: string) => void;
}) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const [enabled, setEnabled] = useState(initial);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const next = !enabled;

  const close = () => {
    setOpen(false);
    setReason("");
    setReasonError("");
  };

  const confirm = async () => {
    if (!reason.trim()) { setReasonError(t("reasonRequired")); return; }
    setBusy(true);
    setFailed("");
    try {
      await service.updateSettings({ "ai.enabled": next }, reason.trim());
      setEnabled(next);
      close();
      onSaved(next ? t("assistantOn") : t("assistantOff"));
    } catch (error) {
      close();
      setFailed(toUserMessage(error, "manageAccount"));
    } finally {
      setBusy(false);
    }
  };

  const fact = (label: string, value: string, mono = false) => (
    <div className="flex min-w-0 flex-col">
      <dt className="text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-text-muted">{label}</dt>
      <dd className={cn("truncate text-[0.8125rem] tabular-nums text-heading", mono && "font-mono")}>{value}</dd>
    </div>
  );

  return (
    <section aria-labelledby="ai-status-title" className="flex flex-col gap-3 rounded-xl border border-divider bg-surface px-4 py-3">
      <h2 id="ai-status-title" className="sr-only">{t("statusTitle")}</h2>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <p className={cn("inline-flex items-center gap-2 rounded-pill border px-3 py-1 text-[0.8125rem] font-semibold", enabled ? "border-success/40 bg-success-surface text-success" : "border-danger/50 bg-danger-surface text-danger")}>
          <span aria-hidden="true" className="relative flex size-2">
            {enabled ? <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" /> : null}
            <span className={cn("relative inline-flex size-2 rounded-full", enabled ? "bg-success" : "bg-danger")} />
          </span>
          <span>{enabled ? t("statusOperational") : t("statusOffShort")}</span>
          <span className="sr-only">: {enabled ? t("statusOn") : t("statusOff")}</span>
        </p>
        <dl className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-x-6 gap-y-2 sm:basis-auto">
          {model ? fact(t("model"), model, true) : null}
          {fact(t("window"), t("windowValue"))}
          {refreshedAt ? fact(t("updated"), refreshedAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })) : null}
        </dl>
        <div className="flex items-center gap-2">
          {onRefresh ? <Button variant="ghost" size="sm" onClick={onRefresh} disabled={refreshing}>{t("refresh")}</Button> : null}
          <Button variant={enabled ? "dangerOutline" : "primary"} size="sm" onClick={() => { setFailed(""); setOpen(true); }}>
            {enabled ? t("turnOffAll") : t("turnOnAll")}
          </Button>
        </div>
      </div>
      {enabled ? null : <p className="text-[0.8125rem] text-text-muted">{t("statusOffHint")}</p>}
      {failed ? <Alert variant="error">{failed}</Alert> : null}
      <ConfirmDialog
        open={open}
        title={next ? t("confirmOnTitle") : t("confirmOffTitle")}
        confirmLabel={next ? t("turnOnAll") : t("turnOffAll")}
        confirmVariant={next ? "primary" : "danger"}
        confirmDisabled={busy}
        onConfirm={confirm}
        onCancel={close}
      >
        <p>{next ? t("confirmOnBody") : t("confirmOffBody")}</p>
        <FormField label={t("reason")} hint={t("reasonHint")} error={reasonError} required className="mt-4">
          <textarea rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} className={cn(inputClasses, "h-auto resize-y py-2.5 leading-6")} />
        </FormField>
      </ConfirmDialog>
    </section>
  );
}
