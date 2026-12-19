"use client";

import { msg } from "@/i18n/message";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useRef, useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { FormField } from "@/components/ui/FormField";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { isForbiddenError } from "@/hooks/useForbidden";
import { isApiError } from "@/libs/api-client";
import { saveDownloadedFile } from "@/libs/downloadFile";
import { toUserMessage } from "@/libs/error-messages";
import { managerImportService } from "@/features/manager-activities/services/manager-import.service";
import type { ManagerImportRow, ManagerImportSession } from "@/features/manager-activities/types/manager-activities";

type Step = { kind: "upload" } | { kind: "review"; session: ManagerImportSession } | { kind: "result"; session: ManagerImportSession };

function RowStatus({ row }: { row: ManagerImportRow }) {
  const t = useTranslations("managerActivities.import");
  return <StatusBadge status={row.status === "valid" ? "approved" : "pending"} label={row.status === "valid" ? t("valid") : t("rejected")} />;
}

function RowTitle({ row }: { row: ManagerImportRow }) {
  const t = useTranslations("managerActivities.import");
  return <span className="break-words text-text-muted">{String(row.proposedValues?.title ?? "") || t("noTitle")}</span>;
}

const COLUMNS: Column<ManagerImportRow>[] = [
  { key: "row", header: msg("managerActivities.import.row"), className: "w-20 text-right whitespace-nowrap tabular-nums text-text-muted", cell: (r) => r.rowNumber },
  { key: "result", header: msg("managerActivities.import.result"), className: "whitespace-nowrap", cell: (r) => <RowStatus row={r} /> },
  { key: "activity", header: msg("managerActivities.import.activity"), cell: (r) => <RowTitle row={r} /> },
  {
    key: "reasons",
    header: msg("managerActivities.import.reasons"),
    cell: (r) =>
      r.errors.length === 0 ? (
        "—"
      ) : (
        <ul className="list-disc pl-4">
          {r.errors.map((e) => (
            <li key={`${e.field}-${e.code}`}>
              <span className="font-medium">{e.field}</span>: {e.message}
            </li>
          ))}
        </ul>
      ),
  },
];

/**
 * Import activities from a CSV or XLSX file (UC-18 A11): upload and validate, review every row with its reason, then confirm to create the
 * valid rows as drafts together, or cancel to create nothing. Imports never publish. A failed confirm keeps the review so it can be retried.
 */
export function ActivityImportPage() {
  const t = useTranslations("managerActivities.import");
  const [step, setStep] = useState<Step>({ kind: "upload" });
  const [pending, setPending] = useState<"upload" | "confirm" | "cancel" | "template" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const tm = useMessage();
  const [fileError, setFileError] = useState<string | undefined>();
  const [confirming, setConfirming] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  if (forbidden) return <ForbiddenView dashboardHref="/manager/dashboard" />;

  async function guard<T>(kind: NonNullable<typeof pending>, work: () => Promise<T>): Promise<T | undefined> {
    if (pending) return undefined;
    setPending(kind);
    setMessage(null);
    try {
      return await work();
    } catch (error) {
      if (isForbiddenError(error)) setForbidden(true);
      else setMessage(isApiError(error) && error.message ? error.message : toUserMessage(error, "load"));
      return undefined;
    } finally {
      setPending(null);
    }
  }

  async function upload(event: FormEvent) {
    event.preventDefault();
    const file = fileInput.current?.files?.[0];
    setFileError(file ? undefined : msg("managerActivities.import.chooseFile"));
    if (!file) return;
    const session = await guard("upload", () => managerImportService.validate(file));
    if (session) setStep({ kind: "review", session });
  }

  async function confirm() {
    if (step.kind !== "review") return;
    setConfirming(false);
    const session = await guard("confirm", () => managerImportService.confirm(step.session.id));
    if (session) setStep({ kind: "result", session });
  }

  async function cancel() {
    if (step.kind !== "review") return;
    const done = await guard("cancel", () => managerImportService.cancel(step.session.id).then(() => true));
    if (done) {
      setStep({ kind: "upload" });
      setMessage(msg("managerActivities.import.cancelled"));
    }
  }

  async function template() {
    const file = await guard("template", () => managerImportService.template());
    if (file) saveDownloadedFile(file, "activity-import-template.csv");
  }

  return (
    <div className="flex flex-col gap-6">
      {message ? <Alert variant={step.kind === "upload" && message === msg("managerActivities.import.cancelled") ? "info" : "error"}>{tm(message)}</Alert> : null}

      {step.kind === "upload" ? (
        <SurfaceCard className="p-6">
          <form onSubmit={upload} noValidate aria-label={t("upload")} className="flex flex-col gap-4">
            <p className="text-[0.9375rem] leading-relaxed text-text-muted">
              {t("intro")}
            </p>
            <FormField label={t("file")} size="comfortable" required error={fileError} hint={t("fileHint")}>
              <TextInput
                ref={fileInput}
                type="file"
                accept=".csv,.xlsx"
                className="h-auto py-2.5 file:mr-3 file:rounded-pill file:border-0 file:bg-surface-muted file:px-4 file:py-2 file:text-sm file:font-semibold file:text-heading hover:file:bg-divider"
              />
            </FormField>
            <div className="flex flex-wrap gap-3 pt-1">
              <Button type="submit" isLoading={pending === "upload"} disabled={pending !== null}>
                {pending === "upload" ? t("checking") : t("check")}
              </Button>
              <Button type="button" variant="outline" isLoading={pending === "template"} disabled={pending !== null} onClick={() => void template()}>
                {pending === "template" ? t("preparing") : t("template")}
              </Button>
              <Button href="/manager/activities" variant="ghost">
                {t("back")}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      ) : null}

      {step.kind === "review" ? (
        <section aria-label={t("review")} className="flex flex-col gap-4">
          <SurfaceCard className="p-5">
            <p role="status" className="text-[0.9375rem] font-medium text-heading">
              {t("summary", { file: step.session.fileName, total: String(step.session.totalRows), valid: String(step.session.validRows), invalid: String(step.session.invalidRows) })}
            </p>
          </SurfaceCard>
          <DataTable caption={t("caption")} columns={COLUMNS} rows={step.session.rows} rowKey={(r) => String(r.rowNumber)} empty={<p className="p-4 text-sm">{t("noRows")}</p>} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" isLoading={pending === "confirm"} disabled={pending !== null || step.session.validRows === 0} onClick={() => setConfirming(true)}>
              {pending === "confirm" ? t("creating") : t("createDrafts", { count: String(step.session.validRows) })}
            </Button>
            <Button type="button" variant="outline" isLoading={pending === "cancel"} disabled={pending !== null} onClick={() => void cancel()}>
              {t("cancel")}
            </Button>
          </div>
          <ConfirmDialog open={confirming} title={t("question")} confirmLabel={t("confirm")} onCancel={() => setConfirming(false)} onConfirm={() => void confirm()}>
            <p>{t("confirmBody", { valid: String(step.session.validRows), invalid: String(step.session.invalidRows) })}</p>
          </ConfirmDialog>
        </section>
      ) : null}

      {step.kind === "result" ? (
        <SurfaceCard className="flex flex-col gap-3 p-6">
          <h2 className="text-lg font-semibold text-heading">{t("finished")}</h2>
          <p role="status" className="text-sm">
            {t("finishedBody", { created: String(step.session.result?.created ?? 0), skipped: String(step.session.result?.skipped ?? 0) })}
          </p>
          <div>
            <Button href="/manager/activities">{t("go")}</Button>
          </div>
        </SurfaceCard>
      ) : null}
    </div>
  );
}
