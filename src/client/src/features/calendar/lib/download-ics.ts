import { generateIcs } from "./ics";
import type { CalendarEvent } from "./events";

/** Builds the .ics in the browser and offers it as a download. */
export function downloadIcs(events: CalendarEvent[], fileName: string, now = new Date()): void {
  const text = generateIcs(events, { origin: window.location.origin, now });
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
