"use client";

import { msg } from "@/i18n/message";
import { useTranslations, useLocale } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useEffect, useRef, useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isForbiddenError } from "@/hooks/useForbidden";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { vnDateTime } from "@/features/manager-activities/mappers/format";
import { checkFile, managerAttachmentService, MAX_FILES, MAX_INLINE_IMAGES } from "@/features/manager-activities/services/manager-attachment.service";
import type { ActivityAttachment } from "@/features/manager-activities/types/manager-activities";

type Props = {
  activityId: string;
  /** The manager is linked (or office) and the activity is Draft, Published or Ongoing; the server checks both again. */
  canChange: boolean;
  /** Told the downloadable files whenever the list is read, so the page preview shows what is there now. */
  onFiles?: (files: ActivityAttachment[]) => void;
};

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const KIND: Record<string, string> = { "application/pdf": "PDF", "image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP" };

/**
 * Files of an activity (UC-18, spec 007 D-050 to D-052): upload, list, download and delete, and the images used inside the text. The type and
 * size are checked before sending and the server's reason is shown when it refuses; a file is fetched with the token and handed to the browser
 * through a blob URL that is revoked right after (D-074). Nothing here notifies anyone (D-077).
 */
export function AttachmentsPanel({ activityId, canChange, onFiles }: Props) {
  const locale = useLocale();
  const t = useTranslations("managerActivities.files");
  const list = useAsyncResource(() => managerAttachmentService.list(activityId), [activityId]);
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const tm = useMessage();
  const [done, setDone] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ActivityAttachment | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const listed = list.data?.files;
  useEffect(() => {
    if (listed) onFiles?.(listed);
  }, [listed, onFiles]);

  if (forbidden || list.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;

  const files = list.data?.files ?? [];
  const images = list.data?.inlineImages ?? [];
  const atCap = files.length >= MAX_FILES;

  function fail(error: unknown) {
    if (isForbiddenError(error)) setForbidden(true);
    else setProblem(isApiError(error) && error.message ? error.message : toUserMessage(error, "load"));
  }

  async function upload(file: File | undefined) {
    if (!file || pending) return;
    setDone(null);
    const reason = checkFile(file, false);
    if (reason) return setProblem(reason);
    setProblem(null);
    setPending(true);
    try {
      await managerAttachmentService.upload(activityId, file);
      setDone(msg("managerActivities.files.added", { name: file.name }));
      list.retry();
    } catch (error) {
      fail(error);
    } finally {
      setPending(false);
      if (input.current) input.current.value = "";
    }
  }

  async function download(a: ActivityAttachment) {
    if (pending) return;
    setProblem(null);
    setDone(null);
    try {
      const blob = await managerAttachmentService.download(activityId, a.attachmentId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = a.fileName;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0); // revoked as soon as the download has started (D-074)
    } catch (error) {
      fail(error);
    }
  }

  async function confirmDelete() {
    const target = toDelete;
    if (!target || pending) return;
    setPending(true);
    setProblem(null);
    setDone(null);
    setToDelete(null);
    try {
      await managerAttachmentService.remove(activityId, target.attachmentId);
      setDone(msg("managerActivities.files.deleted", { name: target.fileName }));
      list.retry();
    } catch (error) {
      fail(error);
    } finally {
      setPending(false);
    }
  }

  const row = (a: ActivityAttachment, withDownload: boolean) => (
    <li key={a.attachmentId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-divider bg-surface p-4">
      <div className="min-w-0">
        <p className="truncate font-semibold text-heading">{a.fileName}</p>
        <p className="text-[0.8125rem] text-text-muted tabular-nums">
          {KIND[a.mimeType] ?? a.mimeType} · {size(a.sizeBytes)} · {vnDateTime(a.createdAt, locale)}
          {a.uploadedByName ? ` · ${a.uploadedByName}` : ""}
        </p>
      </div>
      <div className="flex gap-2">
        {withDownload ? (
          <Button variant="outline" size="sm" onClick={() => void download(a)} aria-label={t("downloadName", { name: a.fileName })}>
            {t("download")}
          </Button>
        ) : null}
        {canChange ? (
          <Button variant="dangerOutline" size="sm" disabled={pending} onClick={() => setToDelete(a)} aria-label={t("deleteName", { name: a.fileName })}>
            {t("delete")}
          </Button>
        ) : null}
      </div>
    </li>
  );

  return (
    <section aria-label={t("label")} className="flex flex-col gap-6">
      {canChange ? (
        <SurfaceCard className="flex flex-col gap-3 p-6">
          <h2 className="text-lg font-semibold text-heading">{t("addTitle")}</h2>
          <p className="text-sm text-text-muted">{t("addHelp", { used: String(files.length), max: String(MAX_FILES) })}</p>
          <div>
            <label className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-divider bg-surface px-4 text-[0.9375rem] font-semibold text-text hover:bg-skeleton/60 ${pending || atCap ? "pointer-events-none opacity-50" : ""}`}>
              {pending ? t("working") : t("choose")}
              <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp" className="sr-only" aria-label={t("choose")} disabled={pending || atCap} onChange={(e) => void upload(e.target.files?.[0])} />
            </label>
          </div>
          {atCap ? <p className="text-sm text-text-muted">{t("atCap", { max: String(MAX_FILES) })}</p> : null}
        </SurfaceCard>
      ) : (
        <Alert variant="info">{t("notAllowed")}</Alert>
      )}

      {done ? <p role="status" className="text-sm font-medium text-success">{tm(done)}</p> : null}
      {problem ? <Alert variant="error">{tm(problem)}</Alert> : null}

      {list.status === "loading" ? <LoadingState label={t("loading")} /> : null}
      {list.status === "error" ? <ErrorState className="min-h-0" title={t("loadFailed")} description={toUserMessage(list.error, "load")} onRetry={list.retry} /> : null}
      {list.status === "success" ? (
        <>
          {files.length === 0 ? <EmptyState className="min-h-0" title={t("none")} description={t("noneDescription")} /> : <ul className="flex flex-col gap-3" aria-label={t("listLabel")}>{files.map((a) => row(a, true))}</ul>}
          {images.length > 0 ? (
            <div className="flex flex-col gap-3">
              <h3 className="text-base font-semibold text-heading">{t("inlineTitle", { used: String(images.length), max: String(MAX_INLINE_IMAGES) })}</h3>
              <p className="text-sm text-text-muted">{t("inlineHelp")}</p>
              <ul className="flex flex-col gap-3" aria-label={t("inlineLabel")}>{images.map((a) => row(a, false))}</ul>
            </div>
          ) : null}
        </>
      ) : null}

      <ConfirmDialog open={toDelete !== null} title={t("question")} confirmLabel={t("delete")} confirmVariant="danger" onConfirm={() => void confirmDelete()} onCancel={() => setToDelete(null)}>
        {toDelete ? t("deleteBody", { name: toDelete.fileName }) : null}
      </ConfirmDialog>
    </section>
  );
}
