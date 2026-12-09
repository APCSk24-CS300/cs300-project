import { DEFAULT_LOCALE, INTL_TAG, type Locale } from "@/i18n/config";
import { msg } from "@/i18n/message";
import { formatActivityTime } from "@/libs/format";

const TIME_ZONE = "Asia/Ho_Chi_Minh";

/** "05/12/2026, 15:00" in Ho Chi Minh City time. */
export function formatDateTime(value: Date | null, locale: Locale = DEFAULT_LOCALE): string {
  if (!value || Number.isNaN(value.getTime())) return "—";
  return new Intl.DateTimeFormat(INTL_TAG[locale], {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(value);
}

/** A session or activity span, e.g. "05/12/2026, 8:00 - 11:00". */
export function formatSpan(start: Date | null, end: Date | null): string {
  if (!start || !end) return msg("registrations.format.toBeAnnounced");
  return formatActivityTime(start, end, { invalid: msg("common.invalidDate") });
}
