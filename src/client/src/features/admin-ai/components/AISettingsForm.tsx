"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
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

/** Allowed range of each number, as the server checks it (`ai.budget_alert_percent` 1 to 100, project limits 1 or more). */
const RANGES: Partial<Record<FormSettingKey, { min: number; max?: number }>> = {
  "ai.budget_alert_percent": { min: 1, max: 100 },
  "ai.limit.project_rpm": { min: 1 },
  "ai.limit.project_rpd": { min: 1 },
};

/** True when the new value is more than 10 times bigger or smaller than the saved one, so a typo stands out. */
function isBigJump(from: string, to: string): boolean {
  const a = Number(from);
  const b = Number(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b < 0) return false;
  return b === 0 || b / a > 10 || a / b > 10;
}

/**
 * FR-026, FR-027: the monthly budget and alert, the default bar sizes and the project limits (the off switch lives in
 * AssistantStatusCard). Only changed values are sent, with a reason; the assistant picks them up within 10 seconds. The
 * changes are listed before saving, and a value more than 10 times off the current one is called out.
 */
export function AISettingsForm({ settings, service, onSaved }: {
  settings: Record<string, unknown>;
  service: AdminAiService;
  onSaved: (message: string) => void;
}) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const initial = Object.fromEntries(FORM_SETTINGS.map(({ key }) => [key, settings[key] === undefined ? "" : String(settings[key])])) as Record<FormSettingKey, string>;
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);

  const changed = FORM_SETTINGS.filter(({ key, kind }) => kind !== "boolean" && values[key] !== saved[key]);
  const shown = (raw: string) => {
    const n = Number(raw);
    return raw.trim() === "" || !Number.isFinite(n) ? (raw.trim() || "—") : n.toLocaleString(locale);
  };
  const jumps = changed.some(({ key }) => isBigJump(saved[key], values[key]));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const changes: Record<string, unknown> = {};
    for (const { key, kind } of changed) {
      const raw = values[key].trim();
      const n = Number(raw);
      const range = RANGES[key] ?? { min: 0 };
      const bad = raw === "" || !Number.isFinite(n) || n < range.min || (range.max !== undefined && n > range.max) || (kind === "integer" && !Number.isInteger(n));
      if (!bad) changes[key] = n;
      else if (range.max !== undefined) next[key] = t("invalidRange", { min: range.min, max: range.max });
      else next[key] = range.min === 0 ? t("invalidNumber") : t("invalidMin", { min: range.min });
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
      <p className="text-[0.8125rem] text-text-muted">{t("barsHint")}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FORM_SETTINGS.filter((s) => s.kind !== "boolean").map(({ key, kind }) => (
          <FormField key={key} label={t(LABELS[key])} error={errors[key]} hideRequirementBadge>
            <input
              type="number"
              inputMode={kind === "decimal" ? "decimal" : "numeric"}
              min={RANGES[key]?.min ?? 0}
              max={RANGES[key]?.max}
              step={kind === "decimal" ? "0.01" : "1"}
              value={values[key]}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
              className={inputClasses}
            />
          </FormField>
        ))}
      </div>
      <FormField label={t("reason")} hint={t("reasonHint")} error={errors.reason} required>
        <textarea rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} className={cn(inputClasses, "h-auto resize-y py-2.5 leading-6")} />
      </FormField>
      {changed.length > 0 ? (
        <div className="rounded-xl border border-divider bg-surface-muted p-3 text-[0.875rem]" aria-live="polite">
          <p className="font-semibold text-heading">{t("reviewTitle")}</p>
          <ul className="mt-1 flex flex-col gap-0.5 tabular-nums">
            {changed.map(({ key }) => (
              <li key={key} className={cn(isBigJump(saved[key], values[key]) && "font-semibold text-warning")}>
                {t("reviewChange", { label: t(LABELS[key]), from: shown(saved[key]), to: shown(values[key]) })}
              </li>
            ))}
          </ul>
          {jumps ? <p className="mt-2 text-warning">{t("bigJump")}</p> : null}
        </div>
      ) : null}
      {failed ? <Alert variant="error">{failed}</Alert> : null}
      <div>
        <Button type="submit" disabled={busy || changed.length === 0}>{t("save")}</Button>
      </div>
    </form>
  );
}
