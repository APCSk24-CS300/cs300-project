"use client";

import { useTranslations } from "next-intl";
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
 * FR-026: the switch that turns the assistant off for everyone. It sits apart from the number settings and always asks
 * first, naming who is affected, with the audit reason inside the dialog.
 */
export function AssistantStatusCard({ enabled: initial, service, onSaved }: {
  enabled: boolean;
  service: AdminAiService;
  onSaved: (message: string) => void;
}) {
  const t = useTranslations("adminAi");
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

  return (
    <section aria-labelledby="ai-status-title" className="flex flex-col gap-3 rounded-2xl border border-divider bg-surface p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="ai-status-title" className="text-lg font-semibold text-heading">{t("statusTitle")}</h2>
          <p className="flex items-center gap-2 text-[0.9375rem] font-semibold text-heading">
            <span aria-hidden="true" className={cn("size-2.5 rounded-full", enabled ? "bg-success" : "bg-danger")} />
            {enabled ? t("statusOn") : t("statusOff")}
          </p>
          <p className="text-[0.8125rem] text-text-muted">{enabled ? t("statusOnHint") : t("statusOffHint")}</p>
        </div>
        <Button variant={enabled ? "dangerOutline" : "primary"} onClick={() => { setFailed(""); setOpen(true); }}>
          {enabled ? t("turnOffAll") : t("turnOnAll")}
        </Button>
      </div>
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
