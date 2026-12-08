"use client";

import { msg } from "@/i18n/message";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useRef, useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CopyField } from "@/components/ui/CopyField";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { toUserMessage } from "@/libs/error-messages";
import { isForbiddenError } from "@/hooks/useForbidden";
import { useAccountMutation } from "@/features/admin-users/hooks/useAccount";
import { adminImportsService } from "@/features/admin-users/services/admin-imports.service";
import {
  IMPORT_RESOURCE_HELP,
  IMPORT_RESOURCE_LABEL,
  type ImportResource,
  type ImportRow,
  type ImportSession,
} from "@/features/admin-users/types/admin-imports";


function RowStatus({ row }: { row: ImportRow }) {
  const t = useTranslations("imports.wizard");
  return (
    <StatusBadge
      status={row.status === "valid" ? "approved" : "pending"}
      label={row.status === "valid" ? (row.action === "none" ? t("noChange") : t("valid")) : t("invalid")}
    />
  );
}

const COLUMNS: Column<ImportRow>[] = [
  { key: "row", header: msg("imports.wizard.row"), className: "w-20 text-right whitespace-nowrap tabular-nums text-text-muted", cell: (r) => r.rowNumber },
  {
    key: "status",
    header: msg("imports.wizard.result"),
    className: "whitespace-nowrap",
    cell: (r) => <RowStatus row={r} />,
  },
  { key: "data", header: msg("imports.wizard.rowData"), cell: (r) => <span className="break-all text-text-muted">{[r.proposedValues.email, r.proposedValues.fullName, r.proposedValues.role, r.proposedValues.code, r.proposedValues.name].filter(Boolean).join(" · ")}</span> },
  {
    key: "reasons",
    header: msg("imports.wizard.reasons"),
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

type Step = { kind: "upload" } | { kind: "review"; session: ImportSession } | { kind: "result"; session: ImportSession };

/**
 * UC-29 steps 3-8: upload a CSV or XLSX file, review each row (valid and invalid, with reasons), then confirm to apply only
 * the valid rows or cancel to change nothing. Created accounts' temporary passwords are shown once, in the result.
 */
export function ImportWizard({ resources = ["users", "user-role"] }: { resources?: ImportResource[] }) {
  const t = useTranslations("imports.wizard");
  const tm = useMessage();
  const [step, setStep] = useState<Step>({ kind: "upload" });
  const [resource, setResource] = useState<ImportResource>(resources[0]);
  const resourceOptions = resources.map((value) => ({ value, label: tm(IMPORT_RESOURCE_LABEL[value]) }));
  const [fileError, setFileError] = useState<string | undefined>();
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const mutation = useAccountMutation();

  if (isForbiddenError(mutation.error)) return <ForbiddenView dashboardHref="/admin/dashboard" />;

  const failure = mutation.error ? toUserMessage(mutation.error, "manageAccount") : null;

  async function validate(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    const file = fileInput.current?.files?.[0];
    if (!file) {
      setFileError(msg("imports.wizard.chooseFile"));
      return;
    }
    setFileError(undefined);
    const session = await mutation.run(() => adminImportsService.validateImport(resource, file));
    if (session) setStep({ kind: "review", session });
  }

  async function confirm() {
    setConfirming(false);
    if (step.kind !== "review") return;
    const id = step.session.id;
    const session = await mutation.run(() => adminImportsService.confirmImport(id));
    if (session) setStep({ kind: "result", session });
  }

  async function cancel() {
    if (step.kind !== "review") return;
    const id = step.session.id;
    const done = await mutation.run(() => adminImportsService.cancelImport(id).then(() => true));
    if (done) {
      setStep({ kind: "upload" });
      setNotice(msg("imports.wizard.cancelled"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {notice ? <Alert variant="info">{tm(notice)}</Alert> : null}
      {failure ? <Alert variant="error">{tm(failure)}</Alert> : null}

      {step.kind === "upload" ? (
        <SurfaceCard className="p-6">
          <form onSubmit={validate} noValidate aria-label={t("upload")} className="flex flex-col gap-4">
            <h2 className="text-lg font-semibold text-heading">{t("upload")}</h2>
            <FormField label={t("what")} size="comfortable" required hint={IMPORT_RESOURCE_HELP[resource]}>
              <Select options={resourceOptions} value={resource} onChange={(e) => setResource(e.target.value as ImportResource)} />
            </FormField>
            <FormField label={t("file")} size="comfortable" required error={fileError} hint={t("fileHint")}>
              <input
                ref={fileInput}
                type="file"
                accept=".csv,.xlsx"
                className="block w-full text-sm text-text file:mr-3 file:rounded-pill file:border-0 file:bg-surface-muted file:px-4 file:py-2 file:font-semibold file:text-heading hover:file:bg-divider"
              />
            </FormField>
            <div>
              <Button type="submit" isLoading={mutation.pending}>
                {t("check")}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      ) : null}

      {step.kind === "review" ? <Review session={step.session} pending={mutation.pending} onConfirm={() => setConfirming(true)} onCancel={cancel} /> : null}
      <ConfirmDialog
        open={confirming}
        title={t("applyQuestion")}
        confirmLabel={t("confirmImport")}
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
      >
        {step.kind === "review"
          ? t("applyBody", { valid: step.session.validRows, invalid: step.session.invalidRows })
          : null}
      </ConfirmDialog>

      {step.kind === "result" ? <Result session={step.session} onAnother={() => setStep({ kind: "upload" })} /> : null}
    </div>
  );
}

function Review({ session, pending, onConfirm, onCancel }: { session: ImportSession; pending: boolean; onConfirm: () => void; onCancel: () => void }) {
  const t = useTranslations("imports.wizard");
  const applicable = session.rows.filter((r) => r.status === "valid" && r.action !== "none").length;
  return (
    <div className="flex flex-col gap-4">
      <SurfaceCard className="p-6">
        <h2 className="text-lg font-semibold text-heading">{t("reviewFile", { file: session.fileName })}</h2>
        <p className="mt-1 text-[0.9375rem] text-text-muted" role="status">
          {t("summary", { total: String(session.totalRows), valid: String(session.validRows), invalid: String(session.invalidRows) })}
        </p>
        {session.resource === "activity-categories" || session.resource === "score-criteria" || session.impact.affectedRecords > 0 ? (
          <p className="mt-1 text-[0.9375rem] text-text-muted" data-testid="import-impact">
            {session.impact.affectedSemesters.length > 0
              ? t("impactSemesters", { semesters: session.impact.affectedSemesters.join(", "), records: session.impact.affectedRecords })
              : t("impact", { records: session.impact.affectedRecords })}
          </p>
        ) : null}
      </SurfaceCard>
      <DataTable
        caption={t("reviewCaption")}
        columns={COLUMNS}
        rows={session.rows}
        rowKey={(r) => String(r.rowNumber)}
        empty={<p className="p-4 text-text-muted">{t("noRows")}</p>}
      />
      <div className="flex flex-wrap gap-3">
        <Button onClick={onConfirm} isLoading={pending} disabled={applicable === 0}>
          {t("confirmRows", { count: applicable })}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={pending}>
          {t("cancelImport")}
        </Button>
      </div>
      {applicable === 0 ? <p className="text-sm text-text-muted">{t("none")}</p> : null}
    </div>
  );
}

function Result({ session, onAnother }: { session: ImportSession; onAnother: () => void }) {
  const t = useTranslations("imports.wizard");
  const result = session.result;
  return (
    <div className="flex flex-col gap-4">
      <Alert variant="success" title={t("applied")}>
        {result ? t("counts", { created: String(result.created), updated: String(result.updated), skipped: String(result.skipped) }) : t("alreadyApplied")}
      </Alert>
      {result && result.credentials.length > 0 ? (
        <SurfaceCard className="p-6">
          <h2 className="text-lg font-semibold text-heading">{t("passwords")}</h2>
          <p className="mt-1 text-sm text-text-muted">
            {t("passwordsHelp")}
          </p>
          <ul className="mt-4 flex flex-col gap-4">
            {result.credentials.map((c) => (
              <li key={c.userId}>
                <CopyField label={c.email} value={c.temporaryPassword} />
              </li>
            ))}
          </ul>
        </SurfaceCard>
      ) : result && result.created > 0 ? (
        <Alert variant="info">{t("passwordsGone")}</Alert>
      ) : null}
      <div>
        <Button variant="outline" onClick={onAnother}>
          {t("another")}
        </Button>
      </div>
    </div>
  );
}
