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

/** One formatter for every part of the activity detail page, always in Ho Chi Minh City time. */
function formatIn(value: Date, locale: Locale, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(INTL_TAG[locale], { timeZone: TIME_ZONE, ...options }).format(value);
}

/** "Tue, 15 Dec 2026" (the year only when asked). */
export function formatDay(value: Date, locale: Locale = DEFAULT_LOCALE, withYear = true): string {
  return formatIn(value, locale, { weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
}

/** "14:00". */
export function formatTime(value: Date, locale: Locale = DEFAULT_LOCALE): string {
  return formatIn(value, locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** "15 Dec" for a span that runs into another day. */
export function formatDayMonth(value: Date, locale: Locale = DEFAULT_LOCALE): string {
  return formatIn(value, locale, { day: "numeric", month: "short" });
}

/** "2026". */
export function formatYear(value: Date, locale: Locale = DEFAULT_LOCALE): string {
  return formatIn(value, locale, { year: "numeric" });
}

/** Whole minutes between two moments, never negative. */
export function durationMinutes(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
}
