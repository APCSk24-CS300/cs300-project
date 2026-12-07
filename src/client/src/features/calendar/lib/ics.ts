import { HCM_OFFSET_MS } from "./dates";
import type { CalendarEvent } from "./events";

const TZ = "Asia/Ho_Chi_Minh";
const pad = (n: number) => String(n).padStart(2, "0");

/** Local time in Asia/Ho_Chi_Minh as `yyyyMMddTHHmmss` (no offset: the VEVENT names the zone). */
function localStamp(date: Date): string {
  const d = new Date(date.getTime() + HCM_OFFSET_MS);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function utcStamp(date: Date): string {
  return `${localStamp(new Date(date.getTime() - HCM_OFFSET_MS))}Z`;
}

/** RFC 5545 text escaping. */
function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines are folded at 75 octets (not in the middle of a character). */
function fold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const width = encoder.encode(char).length;
    // Continuation lines start with a space, which counts toward the 75.
    if (size + width > (parts.length === 0 ? 75 : 74)) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += width;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export interface IcsOptions {
  /** Used to build the absolute link back to the activity (for example `https://myhcmus.example`). */
  origin?: string;
  now?: Date;
}

/** One VCALENDAR with a VEVENT per event, times in Asia/Ho_Chi_Minh. */
export function generateIcs(events: CalendarEvent[], { origin = "", now = new Date() }: IcsOptions = {}): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//myHCMUS//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-TIMEZONE:${TZ}`,
    // Vietnam has no daylight saving: one fixed offset.
    "BEGIN:VTIMEZONE",
    `TZID:${TZ}`,
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:+0700",
    "TZOFFSETTO:+0700",
    "TZNAME:ICT",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];
  for (const event of events) {
    const end = event.end.getTime() > event.start.getTime() ? event.end : new Date(event.start.getTime() + 60 * 60 * 1000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.id}@myhcmus`,
      `DTSTAMP:${utcStamp(now)}`,
      ...(event.allDay
        ? [`DTSTART;VALUE=DATE:${localStamp(event.start).slice(0, 8)}`, `DTEND;VALUE=DATE:${localStamp(new Date(Math.max(end.getTime() - 1, event.start.getTime()) + 86_400_000)).slice(0, 8)}`]
        : [`DTSTART;TZID=${TZ}:${localStamp(event.start)}`, `DTEND;TZID=${TZ}:${localStamp(end)}`]),
      `SUMMARY:${escapeText(event.sessionCount && event.sessionCount > 1 ? `${event.title} (${event.sessionIndex}/${event.sessionCount})` : event.title)}`,
    );
    if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
    lines.push(`URL:${origin}${event.registrationUrl}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
