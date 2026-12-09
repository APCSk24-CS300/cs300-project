import { parseDayKey } from "./dates";

/** Formats a day key for display. The day is built in UTC, so the browser's zone never moves it. */
function format(key: string, tag: string, options: Intl.DateTimeFormatOptions): string {
  const { year, month, day } = parseDayKey(key);
  return new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

export const monthTitle = (key: string, tag: string) => format(key, tag, { month: "long", year: "numeric" });
export const longDay = (key: string, tag: string) => format(key, tag, { weekday: "long", day: "numeric", month: "long" });
export const longDayYear = (key: string, tag: string) => format(key, tag, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const weekdayShort = (key: string, tag: string) => format(key, tag, { weekday: "short" });
export const weekdayNarrow = (key: string, tag: string) => format(key, tag, { weekday: "narrow" });
export const dayNumber = (key: string) => String(parseDayKey(key).day);
export const shortRange = (key: string, tag: string) => format(key, tag, { day: "numeric", month: "short" });
