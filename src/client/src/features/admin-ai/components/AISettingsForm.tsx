"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import { inputClasses } from "@/components/ui/TextInput";
import { cn } from "@/libs/cn";
import { toUserMessage } from "@/libs/error-messages";
import type { AdminAiService } from "@/features/admin-ai/services/admin-ai.service";
import { FORM_SETTINGS, type FormSettingKey } from "@/features/admin-ai/types/admin-ai";

/** Message key of each field's label (typed, so a missing message fails the build). */
const LABELS = {
  "ai.enabled": "settings.ai_enabled",
  "ai.monthly_budget_usd": "settings.ai_monthly_budget_usd",
  "ai.budget_alert_percent": "settings.ai_budget_alert_percent",
  "ai.limit.5h.student": "settings.ai_limit_5h_student",
  "ai.limit.week.student": "settings.ai_limit_week_student",
  "ai.limit.5h.manager": "settings.ai_limit_5h_manager",
  "ai.limit.week.manager": "settings.ai_limit_week_manager",
  "ai.limit.project_rpm": "settings.ai_limit_project_rpm",
  "ai.limit.project_rpd": "settings.ai_limit_project_rpd",
} as const satisfies Record<FormSettingKey, string>;

const REASON_MAX = 500;

/**
 * FR-026, FR-027: the off switch, the monthly budget and alert, the default bar sizes and the project limits. Only
 * changed values are sent, with a reason; the assistant picks them up within 10 seconds.
 */
export function AISettingsForm({ settings, service, onSaved }: {
  settings: Record<string, unknown>;
  service: AdminAiService;
  onSaved: (message: string) => void;
}) {
  const t = useTranslations("adminAi");
  const initial = Object.fromEntries(FORM_SETTINGS.map(({ key }) => [key, settings[key] === undefined ? "" : String(settings[key])])) as Record<FormSettingKey, string>;
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);

  const changed = FORM_SETTINGS.filter(({ key }) => values[key] !== saved[key]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const changes: Record<string, unknown> = {};
    for (const { key, kind } of changed) {
      const raw = values[key].trim();
      if (kind === "boolean") { changes[key] = raw === "true"; continue; }
      const n = Number(raw);
      if (raw === "" || !Number.isFinite(n) || n < 0 || (kind === "integer" && !Number.isInteger(n))) next[key] = t("invalidNumber");
      else changes[key] = n;
    }
    if (!reason.trim()) next.reason = t("reasonRequired");
    setErrors(next);
    setFailed("");
    if (Object.keys(next).length > 0 || changed.length === 0) return;
    setBusy(true);
    try {
      await service.updateSettings(changes, reason.trim());
      setSaved(values);
      setReason("");
      onSaved(t("settingsSaved"));
    } catch (error) {
      setFailed(toUserMessage(error, "manageAccount"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} aria-labelledby="ai-settings-title" className="flex flex-col gap-4 rounded-2xl border border-divider bg-surface p-4 shadow-xs" noValidate>
      <h2 id="ai-settings-title" className="text-lg font-semibold text-heading">{t("settingsTitle")}</h2>
      <Switch
        label={t("settings.ai_enabled")}
        description={t("enabledHint")}
        checked={values["ai.enabled"] !== "false"}
        onChange={(checked) => setValues({ ...values, "ai.enabled": String(checked) })}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FORM_SETTINGS.filter((s) => s.kind !== "boolean").map(({ key, kind }) => (
          <FormField key={key} label={t(LABELS[key])} error={errors[key]} hideRequirementBadge>
            <input
              type="number"
              inputMode={kind === "decimal" ? "decimal" : "numeric"}
              min={0}
              step={kind === "decimal" ? "0.01" : "1"}
              value={values[key]}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
              className={inputClasses}
            />
          </FormField>
        ))}
      </div>
      <FormField label={t("reason")} hint={t("reasonHint")} error={errors.reason} required hideRequirementBadge>
        <textarea rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} className={cn(inputClasses, "h-auto resize-y py-2.5 leading-6")} />
      </FormField>
      {failed ? <Alert variant="error">{failed}</Alert> : null}
      <div>
        <Button type="submit" disabled={busy || changed.length === 0}>{t("save")}</Button>
      </div>
    </form>
  );
}
