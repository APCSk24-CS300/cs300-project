"use client";

import { msg } from "@/i18n/message";
import { useTranslations, useLocale } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { Pagination } from "@/components/ui/Pagination";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { RichTextView } from "@/components/ui/RichTextView";
import { useInlineImages } from "@/features/manager-activities/hooks/useInlineImages";
import { TextInput } from "@/components/ui/TextInput";
import { isBlankDoc, textToDoc, type RichDoc } from "@/libs/rich-document";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isForbiddenError } from "@/hooks/useForbidden";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { vnDateTime } from "@/features/manager-activities/mappers/format";
import { managerAnnouncementService } from "@/features/manager-activities/services/manager-announcement.service";

type Props = {
  activityId: string;
  /** The manager is linked to this activity and it is published or ongoing; the server checks both again. */
  canPublish: boolean;
};

type Problem = { kind: "error" | "warning"; text: string; retryFor?: string } | null;

/**
 * Announcements of an activity (UC-19): the list, newest first, and a form to publish a new one. A blank title or message is stopped with
 * the text kept; if the announcement is published but its notices could not be created, it says so and offers a retry that never notifies twice.
 */
export function AnnouncementsTab({ activityId, canPublish }: Props) {
  const locale = useLocale();
  const t = useTranslations("managerActivities.announcements");
  const [page, setPage] = useState(1);
  const list = useAsyncResource(() => managerAnnouncementService.list(activityId, page), [activityId, page]);
  const [title, setTitle] = useState("");
  const images = useInlineImages(activityId, 0);
  const [doc, setDoc] = useState<RichDoc | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const tm = useMessage();
  const [done, setDone] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  if (forbidden || list.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const local: Record<string, string> = {};
    if (!title.trim()) local.title = msg("managerActivities.announcements.enterTitle");
    if (isBlankDoc(doc)) local.message = msg("managerActivities.announcements.enterMessage");
    setErrors(local);
    setProblem(null);
    setDone(null);
    if (Object.keys(local).length > 0) return;
    setPending(true);
    try {
      const out = await managerAnnouncementService.publish(activityId, { title, bodyDoc: doc! });
      setTitle("");
      setDoc(null);
      setEditorKey((k) => k + 1);
      if (out.notifications.status === "failed") {
        setDone(msg("managerActivities.announcements.publishedOnPage"));
        setProblem({ kind: "warning", text: msg("managerActivities.announcements.notNotified"), retryFor: out.announcement.announcementId });
      } else {
        setDone(msg("managerActivities.announcements.notified", { count: String(out.notifications.recipientCount) }));
      }
      setPage(1);
      list.retry();
    } catch (error) {
      if (isForbiddenError(error)) setForbidden(true);
      else if (isApiError(error) && error.code === "VALIDATION_FAILED" && Object.keys(error.fieldErrors).length > 0) {
        const mapped: Record<string, string> = {};
        for (const [field, message] of Object.entries(error.fieldErrors)) mapped[field === "bodyDoc" || field.startsWith("bodyDoc.") ? "message" : field] = message;
        setErrors(mapped);
      }
      else setProblem({ kind: "error", text: isApiError(error) && error.message ? error.message : toUserMessage(error, "load") });
    } finally {
      setPending(false);
    }
  }

  async function retry(announcementId: string) {
    if (pending) return;
    setPending(true);
    try {
      const out = await managerAnnouncementService.retryNotifications(activityId, announcementId);
      if (out.status === "failed") setProblem({ kind: "warning", text: msg("managerActivities.announcements.stillFailed"), retryFor: announcementId });
      else {
        setProblem(null);
        setDone(msg("managerActivities.announcements.created", { count: String(out.recipientCount) }));
      }
    } catch (error) {
      setProblem({ kind: "error", text: isApiError(error) && error.message ? error.message : toUserMessage(error, "load") });
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label={t("label")} className="flex flex-col gap-6">
      {canPublish ? (
        <SurfaceCard className="p-6">
          <form onSubmit={submit} noValidate aria-label={t("new")} className="flex flex-col gap-4">
            <h2 className="text-lg font-semibold text-heading">{t("new")}</h2>
            <FormField label={t("title")} size="comfortable" required error={errors.title}>
              <TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} disabled={pending} />
            </FormField>
            <FormField label={t("message")} size="comfortable" required error={errors.message}>
              <RichTextEditor key={editorKey} value={doc} onChange={setDoc} label={t("message")} disabled={pending} invalid={Boolean(errors.message)} loadImage={images.loadImage} onUploadImage={images.onUploadImage} imageCount={images.imageCount} maxImages={images.maxImages} />
            </FormField>
            <div>
              <Button type="submit" isLoading={pending} disabled={pending}>
                {pending ? t("publishing") : t("publish")}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      ) : (
        <Alert variant="info">{t("notAllowed")}</Alert>
      )}

      {done ? (
        <p role="status" className="text-sm font-medium text-success">
          {tm(done)}
        </p>
      ) : null}
      {problem ? (
        <Alert variant={problem.kind}>
          <span>{tm(problem.text)} </span>
          {problem.retryFor ? (
            <button type="button" className="font-semibold underline" disabled={pending} onClick={() => void retry(problem.retryFor!)}>
              {t("retryNotices")}
            </button>
          ) : null}
        </Alert>
      ) : null}

      {list.status === "loading" ? <LoadingState label={t("loading")} /> : null}
      {list.status === "error" ? <ErrorState className="min-h-0" title={t("loadFailed")} description={toUserMessage(list.error, "load")} onRetry={list.retry} /> : null}
      {list.status === "success" && list.data ? (
        list.data.items.length === 0 ? (
          <EmptyState className="min-h-0" title={t("none")} description={t("noneDescription")} />
        ) : (
          <>
            <ul className="flex flex-col gap-3">
              {list.data.items.map((a) => (
                <li key={a.announcementId} className="rounded-lg border border-divider bg-surface p-5 shadow-xs">
                  <h3 className="text-base font-semibold text-heading">{a.title}</h3>
                  <p className="mt-0.5 text-[0.8125rem] text-text-muted tabular-nums">
                    {vnDateTime(a.publishedAt, locale)}
                    {a.authorName ? ` · ${a.authorName}` : ""}
                  </p>
                  <RichTextView className="mt-2.5" doc={(a.bodyDoc as RichDoc | null | undefined) ?? textToDoc(a.message)} loadImage={images.loadImage} />
                </li>
              ))}
            </ul>
            {list.data.totalPages > 1 ? <Pagination page={list.data.page} totalPages={list.data.totalPages} onPageChange={setPage} /> : null}
          </>
        )
      ) : null}
    </section>
  );
}
