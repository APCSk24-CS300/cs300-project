"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { INTL_TAG, type Locale } from "@/i18n/config";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { inputClasses } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { cn } from "@/libs/cn";
import { toUserMessage } from "@/libs/error-messages";
import { adminAiFlagService, type AdminAiFlagService } from "@/features/admin-ai-flags/services/admin-ai-flags.service";
import type { FlagDetail, ReviewStatus } from "@/features/admin-ai-flags/types/admin-ai-flags";

/** Same cap as the server (AdminAiFlagService). */
export const REVIEW_NOTE_MAX = 1000;

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};
export const formatFlagTime = (iso: string, locale: Locale) => new Intl.DateTimeFormat(INTL_TAG[locale], TIME_OPTIONS).format(new Date(iso));

const ACTIONS: { status: ReviewStatus; label: "markFalsePositive" | "markConfirmedAbuse" | "markBypassFound"; variant: "outline" | "danger" | "dangerOutline" }[] = [
  { status: "false_positive", label: "markFalsePositive", variant: "outline" },
  { status: "confirmed_abuse", label: "markConfirmedAbuse", variant: "dangerOutline" },
  { status: "bypass_found", label: "markBypassFound", variant: "danger" },
];

export type ReviewResult = "done" | "conflict";

const CATEGORIES = ["injection_attempt", "other_person_data"] as const;

/** The category in words, or its code when the server sends one this screen does not know. */
export function categoryLabel(t: ReturnType<typeof useTranslations<"adminAiFlags">>, category: string): string {
  const known = CATEGORIES.find((c) => c === category);
  return known ? t(`categories.${known}`) : category;
}

function Text({ title, value }: { title: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      <p className="whitespace-pre-wrap break-words rounded-lg border border-divider bg-surface-muted p-3 text-sm text-text">{value || "—"}</p>
    </div>
  );
}

function FlagBody({ flag, service, onReviewed }: { flag: FlagDetail; service: AdminAiFlagService; onReviewed: (result: ReviewResult) => void }) {
  const t = useTranslations("adminAiFlags");
  const locale = useLocale();
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | undefined>();
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<ReviewStatus | null>(null);

  const review = async (status: ReviewStatus) => {
    if (!note.trim()) {
      setNoteError(t("noteRequired"));
      return;
    }
    setNoteError(undefined);
    setFailed(null);
    setBusy(status);
    try {
      await service.reviewFlag(flag.flagId, status, note.trim());
      onReviewed("done");
    } catch (error) {
      if (isApiError(error) && error.status === 409) onReviewed("conflict");
      else setFailed(t("reviewFailed"));
    } finally {
      setBusy(null);
    }
  };

  const request = flag.request;
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-text-muted">{t("when")}</dt>
        <dd className="tabular-nums text-text">{formatFlagTime(flag.createdAt, locale)}</dd>
        <dt className="text-text-muted">{t("category")}</dt>
        <dd className="text-text">{categoryLabel(t, flag.category)}</dd>
        <dt className="text-text-muted">{t("severity")}</dt>
        <dd className="text-text">{t(`severityOptions.${flag.severity}`)}</dd>
        <dt className="text-text-muted">{t("user")}</dt>
        <dd className="font-mono text-[0.8125rem] text-text">{flag.userId ?? "—"}</dd>
      </dl>
      <p className="text-xs text-text-muted">{t("expires", { date: formatFlagTime(flag.expiresAt, locale) })}</p>

      <Text title={t("question")} value={flag.redactedPrompt} />

      <section className="flex flex-col gap-1.5" aria-label={t("history")}>
        <h3 className="text-sm font-semibold text-heading">{t("history")}</h3>
        {flag.history.length === 0 ? (
          <p className="text-sm text-text-muted">{t("noHistory")}</p>
        ) : (
          <ol className="flex max-h-60 flex-col gap-2 overflow-auto rounded-lg border border-divider bg-surface-muted p-3">
            {flag.history.map((turn, index) => (
              <li key={index} className="text-sm">
                <span className="font-semibold text-heading">{turn.role === "user" ? t("you") : t("assistant")}: </span>
                <span className="whitespace-pre-wrap break-words text-text">{turn.text}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <Text title={t("reply")} value={flag.modelReply} />

      {request ? (
        <section className="flex flex-col gap-1.5" aria-label={t("metadata")}>
          <h3 className="text-sm font-semibold text-heading">{t("metadata")}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-text-muted">{t("requestId")}</dt>
            <dd className="break-all font-mono text-xs text-text">{flag.requestId}</dd>
            <dt className="text-text-muted">{t("outcome")}</dt>
            <dd className="font-mono text-xs text-text">{request.outcome}</dd>
            <dt className="text-text-muted">{t("blockReason")}</dt>
            <dd className="font-mono text-xs text-text">{request.blockReason ?? "—"}</dd>
            <dt className="text-text-muted">{t("units")}</dt>
            <dd className="tabular-nums text-text">{request.units}</dd>
            <dt className="text-text-muted">{t("latency")}</dt>
            <dd className="tabular-nums text-text">{request.latencyMs}</dd>
          </dl>
          <h4 className="mt-1 text-sm font-semibold text-heading">{t("toolCalls")}</h4>
          {request.toolCalls.length === 0 ? (
            <p className="text-sm text-text-muted">{t("noToolCalls")}</p>
          ) : (
            <ul className="flex flex-col gap-1 font-mono text-xs text-text">
              {request.toolCalls.map((call, index) => (
                <li key={index} className="break-all">
                  {call.toolName} {JSON.stringify(call.arguments)} {call.allowed ? "" : "(denied)"}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <section className="flex flex-col gap-3 border-t border-divider pt-4" aria-label={t("reviewTitle")}>
        <h3 className="text-sm font-semibold text-heading">{t("reviewTitle")}</h3>
        {flag.status === "open" ? (
          <>
            <FormField label={t("note")} hint={t("noteHint")} error={noteError} required hideRequirementBadge>
              <textarea
                rows={3}
                value={note}
                maxLength={REVIEW_NOTE_MAX}
                onChange={(event) => setNote(event.target.value)}
                className={cn(inputClasses, "h-auto resize-y py-2.5 leading-6")}
              />
            </FormField>
            {failed ? <Alert variant="error">{failed}</Alert> : null}
            <div className="flex flex-wrap gap-3">
              {ACTIONS.map((action) => (
                <Button
                  key={action.status}
                  variant={action.variant}
                  isLoading={busy === action.status}
                  disabled={busy !== null}
                  onClick={() => void review(action.status)}
                >
                  {t(action.label)}
                </Button>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-text">
            {t("reviewed", { status: t(`statusOptions.${flag.status}`), by: flag.reviewedBy ?? "—" })}
            {flag.reviewNote ? <span className="mt-1 block whitespace-pre-wrap break-words text-text-muted">{flag.reviewNote}</span> : null}
          </p>
        )}
      </section>
    </div>
  );
}

/** One flag in full (FR-033): the redacted question, history and reply, the request metadata, and the three review actions. */
export function AiFlagDialog({
  flagId,
  onClose,
  onReviewed,
  service = adminAiFlagService,
}: {
  flagId: string | null;
  onClose: () => void;
  onReviewed: (result: ReviewResult) => void;
  service?: AdminAiFlagService;
}) {
  const t = useTranslations("adminAiFlags");
  const resource = useAsyncResource<FlagDetail>(() => service.getFlag(flagId ?? ""), [flagId], flagId !== null);
  return (
    <Dialog open={flagId !== null} title={t("detailTitle", { id: flagId ?? "" })} onClose={onClose}>
      {flagId === null ? null : resource.status === "loading" ? (
        <LoadingState label={t("detailLoading")} />
      ) : resource.status === "success" && resource.data ? (
        <FlagBody key={resource.data.flagId} flag={resource.data} service={service} onReviewed={onReviewed} />
      ) : (
        <ErrorState className="min-h-0 border-0" title={t("detailFailed")} description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />
      )}
      <div className="mt-4 flex justify-end border-t border-divider pt-4">
        <Button type="button" variant="outline" onClick={onClose}>
          {t("close")}
        </Button>
      </div>
    </Dialog>
  );
}
