"use client";

import { useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { isApiError } from "@/libs/api-client";
import { saveDownloadedFile } from "@/libs/downloadFile";
import { toUserMessage } from "@/libs/error-messages";
import { calendarService, type CalendarService } from "../services/calendar.service";
import type { CalendarExportFile } from "../types";

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

function exportFailureMessage(error: unknown): string {
  if (isApiError(error)) return toUserMessage(error, "load");
  if (error instanceof Error && error.message.trim()) return error.message;
  return "The calendar export could not be generated. Please try again.";
}

function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === "function") return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("The calendar file could not be read."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("The calendar file could not be read."));
    reader.readAsText(blob);
  });
}

export function CalendarExportButton({
  service = calendarService,
}: {
  service?: Pick<CalendarService, "exportCalendar">;
}) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const pendingRef = useRef(false);

  async function run(): Promise<void> {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setFailed(null);
    setDone(null);

    try {
      let file: CalendarExportFile;
      try {
        file = await service.exportCalendar();
      } catch (error) {
        if (!isAbortError(error)) setFailed(exportFailureMessage(error));
        return;
      }

      try {
        const hasEvents = (await readBlobText(file.blob)).includes("BEGIN:VEVENT");
        const fileName = saveDownloadedFile(
          {
            data: file.blob,
            headers: new Headers({ "Content-Disposition": `attachment; filename="${file.fileName}"` }),
          },
          file.fileName,
        );
        setDone(hasEvents
          ? `${fileName} was downloaded.`
          : `No confirmed activities were found. ${fileName} was downloaded.`);
      } catch {
        setFailed("The browser blocked the calendar download.");
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        isLoading={pending}
        disabled={pending}
        onClick={() => void run()}
      >
        {pending ? "Preparing calendar…" : "Export calendar"}
      </Button>
      {done ? <p role="status" className="text-sm font-medium text-success">{done}</p> : null}
      {failed ? (
        <Alert variant="error">
          <span>{failed} </span>
          <button type="button" className="font-semibold underline" disabled={pending} onClick={() => void run()}>
            Try again
          </button>
        </Alert>
      ) : null}
    </div>
  );
}
