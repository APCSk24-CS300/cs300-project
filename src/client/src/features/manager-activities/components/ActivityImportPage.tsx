"use client";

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

const COLUMNS: Column<ManagerImportRow>[] = [
  { key: "row", header: "Row", className: "w-20 text-right whitespace-nowrap tabular-nums text-text-muted", cell: (r) => r.rowNumber },
  { key: "result", header: "Result", className: "whitespace-nowrap", cell: (r) => <StatusBadge status={r.status === "valid" ? "approved" : "pending"} label={r.status === "valid" ? "Valid" : "Rejected"} /> },
  { key: "activity", header: "Activity", cell: (r) => <span className="break-words text-text-muted">{String(r.proposedValues?.title ?? "") || "(no title)"}</span> },
  {
    key: "reasons",
    header: "Reasons",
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
  const [step, setStep] = useState<Step>({ kind: "upload" });
  const [pending, setPending] = useState<"upload" | "confirm" | "cancel" | "template" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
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
    setFileError(file ? undefined : "Choose a CSV or XLSX file");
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
      setMessage("Import cancelled. Nothing was created.");
    }
  }

  async function template() {
    const file = await guard("template", () => managerImportService.template());
    if (file) saveDownloadedFile(file, "activity-import-template.csv");
  }

  return (
    <div className="flex flex-col gap-6">
      {message ? <Alert variant={step.kind === "upload" && message.startsWith("Import cancelled") ? "info" : "error"}>{message}</Alert> : null}

      {step.kind === "upload" ? (
        <SurfaceCard className="p-6">
          <form onSubmit={upload} noValidate aria-label="Upload an activity file" className="flex flex-col gap-4">
            <p className="text-[0.9375rem] leading-relaxed text-text-muted">
              One row is one activity with one session. Every row is checked with the same rules as a new activity, and you review the result before anything is created. Imported activities are drafts.
            </p>
            <FormField label="File (CSV or XLSX)" size="comfortable" required error={fileError} hint="Up to 2 MB and 5,000 rows. List values are separated by semicolons.">
              <TextInput
                ref={fileInput}
                type="file"
                accept=".csv,.xlsx"
                className="h-auto py-2.5 file:mr-3 file:rounded-pill file:border-0 file:bg-surface-muted file:px-4 file:py-2 file:text-sm file:font-semibold file:text-heading hover:file:bg-divider"
              />
            </FormField>
            <div className="flex flex-wrap gap-3 pt-1">
              <Button type="submit" isLoading={pending === "upload"} disabled={pending !== null}>
                {pending === "upload" ? "Checking the file…" : "Check the file"}
              </Button>
              <Button type="button" variant="outline" isLoading={pending === "template"} disabled={pending !== null} onClick={() => void template()}>
                {pending === "template" ? "Preparing…" : "Download the template"}
              </Button>
              <Button href="/manager/activities" variant="ghost">
                Back to activities
              </Button>
            </div>
          </form>
        </SurfaceCard>
      ) : null}

      {step.kind === "review" ? (
        <section aria-label="Review" className="flex flex-col gap-4">
          <SurfaceCard className="p-5">
            <p role="status" className="text-[0.9375rem] font-medium text-heading">
              {step.session.fileName}: {step.session.totalRows} rows, {step.session.validRows} valid, {step.session.invalidRows} rejected. Rejected rows are not created.
            </p>
          </SurfaceCard>
          <DataTable caption="Rows of the file" columns={COLUMNS} rows={step.session.rows} rowKey={(r) => String(r.rowNumber)} empty={<p className="p-4 text-sm">The file has no rows.</p>} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" isLoading={pending === "confirm"} disabled={pending !== null || step.session.validRows === 0} onClick={() => setConfirming(true)}>
              {pending === "confirm" ? "Creating…" : `Create ${step.session.validRows} drafts`}
            </Button>
            <Button type="button" variant="outline" isLoading={pending === "cancel"} disabled={pending !== null} onClick={() => void cancel()}>
              Cancel import
            </Button>
          </div>
          <ConfirmDialog open={confirming} title="Create these activities?" confirmLabel="Create drafts" onCancel={() => setConfirming(false)} onConfirm={() => void confirm()}>
            <p>{step.session.validRows} valid rows become drafts together; the {step.session.invalidRows} rejected rows are not created. You can edit and publish each draft afterwards.</p>
          </ConfirmDialog>
        </section>
      ) : null}

      {step.kind === "result" ? (
        <SurfaceCard className="flex flex-col gap-3 p-6">
          <h2 className="text-lg font-semibold text-heading">Import finished</h2>
          <p role="status" className="text-sm">
            {step.session.result?.created ?? 0} drafts were created and {step.session.result?.skipped ?? 0} rows were not.
          </p>
          <div>
            <Button href="/manager/activities">Go to Manage Activities</Button>
          </div>
        </SurfaceCard>
      ) : null}
    </div>
  );
}
