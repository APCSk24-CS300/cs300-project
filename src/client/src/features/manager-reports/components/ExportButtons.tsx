"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { isApiError } from "@/libs/api-client";
import { saveDownloadedFile } from "@/libs/downloadFile";
import { toUserMessage } from "@/libs/error-messages";
import { managerReportService } from "@/features/manager-reports/services/manager-report.service";
import type { ExportFormat, ReportArea, ReportQuery } from "@/features/manager-reports/types/manager-reports";

type Props = {
  area: ReportArea;
  query: ReportQuery;
};

/**
 * Download the report of one area as CSV or PDF (UC-20 step 6, A6, A7). Both files are produced by the server from the same query as the
 * screen. While a file is being prepared the buttons are disabled; if the server cannot produce it, nothing is saved and the manager can try
 * again; the records are never changed.
 */
export function ExportButtons({ area, query }: Props) {
  const [pending, setPending] = useState<ExportFormat | null>(null);
  const [failed, setFailed] = useState<{ format: ExportFormat; text: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function run(format: ExportFormat) {
    if (pending) return;
    setPending(format);
    setFailed(null);
    setDone(null);
    try {
      const file = await managerReportService.download(area, format, query);
      const name = saveDownloadedFile(file, `activity-report-${area}.${format}`);
      setDone(`${name} was downloaded.`);
    } catch (error) {
      setFailed({ format, text: isApiError(error) && error.code === "EXPORT_FAILED" ? "The report could not be produced. No file was created." : toUserMessage(error, "load") });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-2" aria-label="Export this report" role="group">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" isLoading={pending === "csv"} disabled={pending !== null} onClick={() => void run("csv")}>
          {pending === "csv" ? "Preparing CSV…" : "Download CSV"}
        </Button>
        <Button type="button" variant="outline" size="sm" isLoading={pending === "pdf"} disabled={pending !== null} onClick={() => void run("pdf")}>
          {pending === "pdf" ? "Preparing PDF…" : "Download PDF"}
        </Button>
      </div>
      {done ? (
        <p role="status" className="text-sm font-medium text-success">
          {done}
        </p>
      ) : null}
      {failed ? (
        <Alert variant="error">
          <span>{failed.text} </span>
          <button type="button" className="font-semibold underline" disabled={pending !== null} onClick={() => void run(failed.format)}>
            Try again
          </button>
        </Alert>
      ) : null}
    </div>
  );
}
