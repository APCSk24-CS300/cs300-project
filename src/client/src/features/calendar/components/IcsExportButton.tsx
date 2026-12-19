"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { downloadIcs } from "../lib/download-ics";
import type { CalendarEvent } from "../lib/events";

function DownloadIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true" className="size-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 3v10m0 0 4-4m-4 4-4-4M4 16h12" />
    </svg>
  );
}

/**
 * Downloads the student's upcoming registered and followed events as one .ics file, made in the
 * browser. On a phone it is an icon button (the name stays for screen readers).
 */
export function IcsExportButton({ events, now }: { events: CalendarEvent[]; now: Date }) {
  const t = useTranslations("calendar");
  const [message, setMessage] = useState<"nothingToExport" | "downloaded" | null>(null);

  function download() {
    const upcoming = events.filter((event) => (event.status === "registered" || event.status === "following") && event.end.getTime() >= now.getTime());
    if (upcoming.length === 0) {
      setMessage("nothingToExport");
      return;
    }
    downloadIcs(upcoming, "myHCMUS-calendar.ics", now);
    setMessage("downloaded");
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="outline" leftIcon={<DownloadIcon />} onClick={download} className="max-sm:px-3">
        <span className="max-sm:sr-only">{t("subscribe")}</span>
      </Button>
      <p role="status" className="max-w-64 text-right text-xs text-text-muted empty:hidden">{message ? t(message) : null}</p>
    </div>
  );
}
