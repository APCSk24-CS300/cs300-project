"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { inputClasses } from "@/components/ui/TextInput";
import { groupDigits } from "@/features/admin-ai/components/console";
import { GroupedNumberInput } from "@/features/admin-ai/components/GroupedNumberInput";
import { UnsavedChangesDialog } from "@/components/ui/UnsavedChangesDialog";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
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

/** The number settings in the groups an operator thinks in: money, each role's bars, and the whole project's rate. */
const GROUPS = [
  { title: "groupBudget", keys: ["ai.monthly_budget_usd", "ai.budget_alert_percent"] },
  { title: "groupStudent", keys: ["ai.limit.5h.student", "ai.limit.week.student"] },
  { title: "groupManager", keys: ["ai.limit.5h.manager", "ai.limit.week.manager"] },
  { title: "groupProject", keys: ["ai.limit.project_rpm", "ai.limit.project_rpd"] },
] as const;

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
 * changes are listed before saving, and a value more than 10 times off the current one is called out. Nothing should
 * surprise: an edited field is marked and names its saved value, Undo puts every field back, Save says how many changes
 * it sends, and leaving the page with unsaved edits asks first.
 */
export function AISettingsForm({ settings, service, onSaved, onDirtyChange }: {
  settings: Record<string, unknown>;
  service: AdminAiService;
  onSaved: (message: string) => void;
  /** Told whether there are unsaved edits, so a folded section can say so. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useTranslations("adminAi");
  const initial = Object.fromEntries(FORM_SETTINGS.map(({ key }) => [key, settings[key] === undefined ? "" : String(settings[key])])) as Record<FormSettingKey, string>;
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);

  const changed = FORM_SETTINGS.filter(({ key, kind }) => kind !== "boolean" && values[key] !== saved[key]);
  const shown = (raw: string) => (raw.trim() === "" ? "—" : groupDigits(raw));
  const jumps = changed.some(({ key }) => isBigJump(saved[key], values[key]));
  const guard = useUnsavedChangesGuard(changed.length > 0);
  const dirty = changed.length > 0;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const undo = () => {
    setValues(saved);
    setErrors({});
    setFailed("");
  };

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

  const field = (key: Exclude<FormSettingKey, "ai.enabled">) => {
    const kind = FORM_SETTINGS.find((item) => item.key === key)!.kind;
    return (
      <FormField key={key} label={t(LABELS[key])} error={errors[key]} hint={values[key] !== saved[key] ? t("savedValue", { value: shown(saved[key]) }) : undefined} hideRequirementBadge className="[&_label]:text-[0.8125rem] [&_label]:font-medium [&_label]:text-text">
        <GroupedNumberInput
          decimal={kind === "decimal"}
          value={values[key]}
          onChange={(next) => setValues({ ...values, [key]: next })}
          className={cn(inputClasses, "h-10 rounded-lg border px-3 font-mono text-[0.9375rem] tabular-nums", values[key] !== saved[key] && "border-primary")}
        />
      </FormField>
    );
  };

  return (
    <form onSubmit={submit} aria-labelledby="ai-settings-title" className="flex min-w-0 flex-col rounded-xl border border-divider bg-surface" noValidate>
      <header className="flex min-h-11 items-center border-b border-divider px-4 py-2">
        <h2 id="ai-settings-title" className="text-[0.8125rem] font-semibold uppercase tracking-[0.06em] text-text-muted">{t("settingsTitle")}</h2>
      </header>
      <div className="flex flex-col gap-4 p-4">
        <p className="text-[0.8125rem] text-text-muted">{t("barsHint")}</p>
        <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
          {GROUPS.map((group) => (
            <fieldset key={group.title} className="flex min-w-0 flex-col gap-3 rounded-lg border border-divider p-3">
              <legend className="px-1 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-text-muted">{t(group.title)}</legend>
              <div className="grid gap-3 sm:grid-cols-2">{group.keys.map(field)}</div>
            </fieldset>
          ))}
        </div>
        <FormField label={t("reason")} hint={t("reasonHint")} error={errors.reason} required>
          <textarea rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} className={cn(inputClasses, "h-auto resize-y rounded-lg border px-3 py-2 text-[0.9375rem] leading-6")} />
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
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || changed.length === 0}>{changed.length > 0 ? t("saveCount", { count: changed.length }) : t("save")}</Button>
          {changed.length > 0 ? <Button type="button" variant="ghost" onClick={undo} disabled={busy}>{t("undo")}</Button> : null}
          {changed.length === 0 ? <span className="text-[0.8125rem] text-text-muted">{t("noChanges")}</span> : null}
        </div>
        <UnsavedChangesDialog open={guard.open} onStay={guard.stay} onLeave={guard.leave} />
      </div>
    </form>
  );
}
