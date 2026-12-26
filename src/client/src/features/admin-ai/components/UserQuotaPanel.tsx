"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormField } from "@/components/ui/FormField";
import { inputClasses } from "@/components/ui/TextInput";
import { cn } from "@/libs/cn";
import { groupDigits } from "@/features/admin-ai/components/console";
import { GroupedNumberInput } from "@/features/admin-ai/components/GroupedNumberInput";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import type { AdminAiService } from "@/features/admin-ai/services/admin-ai.service";
import type { UserQuota, UserQuotaChange } from "@/features/admin-ai/types/admin-ai";

/**
 * FR-027: one user's bar sizes and pause. Look up by user id, then change sizes, switch off, or lift a pause. Switching a
 * user off asks first.
 */
export function UserQuotaPanel({ service, onSaved }: { service: AdminAiService; onSaved: (message: string) => void }) {
  const t = useTranslations("adminAi");
  const locale = useLocale();
  const [userId, setUserId] = useState("");
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [limit5h, setLimit5h] = useState("");
  const [limitWeek, setLimitWeek] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  const show = (q: UserQuota) => {
    setQuota(q);
    setLimit5h(q.limit5h === null ? "" : String(q.limit5h));
    setLimitWeek(q.limitWeek === null ? "" : String(q.limitWeek));
  };

  const lookUp = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setQuota(null);
    if (!userId.trim()) { setError(t("lookUpEmpty")); return; }
    try {
      show(await service.getUserQuota(userId.trim()));
    } catch (err) {
      setError(isApiError(err) && err.status === 404 ? t("userNotFound") : toUserMessage(err, "load"));
    }
  };

  const apply = async (change: Omit<UserQuotaChange, "reason">) => {
    if (!quota) return;
    if (!reason.trim()) { setError(t("reasonRequired")); return; }
    setBusy(true);
    setError("");
    try {
      show(await service.updateUserQuota(quota.userId, { ...change, reason: reason.trim() }));
      setReason("");
      onSaved(t("quotaSaved"));
    } catch (err) {
      setError(toUserMessage(err, "manageAccount"));
    } finally {
      setBusy(false);
    }
  };

  const size = (raw: string) => (raw.trim() === "" ? null : Number(raw));
  const sizesValid = [limit5h, limitWeek].every((raw) => raw.trim() === "" || (Number.isInteger(Number(raw)) && Number(raw) >= 0));
  const n = (v: number) => groupDigits(String(v));
  const compactInput = cn(inputClasses, "h-10 rounded-lg border px-3 font-mono text-[0.9375rem]");
  const bar = (used: number, limit: number) => {
    const share = limit > 0 ? Math.min(100, (used / limit) * 100) : 100;
    return (
      <span aria-hidden="true" className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-muted">
        <span className={cn("block h-full rounded-full", share >= 100 ? "bg-danger" : share >= 80 ? "bg-warning" : "bg-primary")} style={{ width: `${share}%` }} />
      </span>
    );
  };
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale) : "—");

  return (
    <section aria-labelledby="ai-user-quota" className="flex min-w-0 flex-col rounded-xl border border-divider bg-surface">
      <header className="flex min-h-11 items-center border-b border-divider px-4 py-2">
        <h2 id="ai-user-quota" className="text-[0.8125rem] font-semibold uppercase tracking-[0.06em] text-text-muted">{t("quotaTitle")}</h2>
      </header>
      <div className="flex flex-col gap-4 p-4">
        <form role="search" aria-label={t("quotaTitle")} onSubmit={lookUp} className="flex flex-wrap items-end gap-3">
          <FormField label={t("userId")} hideRequirementBadge className="min-w-56 flex-1">
            <input value={userId} onChange={(event) => setUserId(event.target.value)} className={compactInput} autoComplete="off" />
          </FormField>
          <Button type="submit" variant="outline" size="sm">{t("lookUp")}</Button>
        </form>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {quota ? (
          <div className="flex flex-col gap-4">
            <dl className="grid gap-3 text-[0.8125rem] sm:grid-cols-2">
              <div><dt className="text-text-muted">{t("bar5h")}</dt><dd className="font-mono tabular-nums">{t("barValue", { used: n(quota.bars["5h"].used), limit: n(quota.bars["5h"].limit) })}{bar(quota.bars["5h"].used, quota.bars["5h"].limit)}</dd></div>
              <div><dt className="text-text-muted">{t("barWeek")}</dt><dd className="font-mono tabular-nums">{t("barValue", { used: n(quota.bars.week.used), limit: n(quota.bars.week.limit) })}{bar(quota.bars.week.used, quota.bars.week.limit)}</dd></div>
              <div><dt className="text-text-muted">{t("pause")}</dt><dd>{quota.aiDisabled ? t("switchedOff") : quota.pause.paused ? t("pausedUntil", { time: when(quota.pause.resumesAt) }) : t("notPaused")}</dd></div>
              <div><dt className="text-text-muted">{t("lastChange")}</dt><dd>{quota.updatedAt ? `${when(quota.updatedAt)} · ${quota.reason ?? ""}` : "—"}</dd></div>
            </dl>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label={t("limit5h")} hint={t("limitHint")} hideRequirementBadge>
                <GroupedNumberInput value={limit5h} onChange={setLimit5h} className={compactInput} />
              </FormField>
              <FormField label={t("limitWeek")} hint={t("limitHint")} hideRequirementBadge>
                <GroupedNumberInput value={limitWeek} onChange={setLimitWeek} className={compactInput} />
              </FormField>
            </div>
            <FormField label={t("reason")} required>
              <input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} className={compactInput} />
            </FormField>
            <div className="flex flex-wrap gap-3">
              <Button disabled={busy || !sizesValid} onClick={() => apply({ limit5h: size(limit5h), limitWeek: size(limitWeek) })}>{t("saveSizes")}</Button>
              <Button variant="outline" disabled={busy || !quota.pause.paused || quota.aiDisabled} onClick={() => apply({ clearCooldown: true })}>{t("liftPause")}</Button>
              {quota.aiDisabled ? (
                <Button variant="outline" disabled={busy} onClick={() => apply({ aiDisabled: false })}>{t("switchOn")}</Button>
              ) : (
                <Button variant="dangerOutline" disabled={busy} onClick={() => {
                  if (!reason.trim()) { setError(t("reasonRequired")); return; }
                  setConfirmOff(true);
                }}>{t("switchOff")}</Button>
              )}
            </div>
            <ConfirmDialog
              open={confirmOff}
              title={t("confirmUserOffTitle", { userId: quota.userId })}
              confirmLabel={t("switchOff")}
              confirmVariant="danger"
              confirmDisabled={busy}
              onConfirm={() => { setConfirmOff(false); void apply({ aiDisabled: true }); }}
              onCancel={() => setConfirmOff(false)}
            >
              <p>{t("confirmUserOffBody")}</p>
            </ConfirmDialog>
          </div>
        ) : null}
      </div>
    </section>
  );
}
