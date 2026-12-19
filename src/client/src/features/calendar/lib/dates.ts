/**
 * Calendar date helpers. Every day is a "day key" (`yyyy-MM-dd`) in the school's time zone
 * (Asia/Ho_Chi_Minh, UTC+7, no daylight saving), so a day never shifts with the browser's zone.
 * Weeks start on Monday.
 */
export const HCM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, "0");

export interface YMD {
  year: number;
  /** 1-12 */
  month: number;
  day: number;
}

export function dayKeyOf(date: Date): string {
  return new Date(date.getTime() + HCM_OFFSET_MS).toISOString().slice(0, 10);
}

export function parseDayKey(key: string): YMD {
  const [year, month, day] = key.split("-").map(Number);
  return { year: year!, month: month!, day: day! };
}

export function isDayKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const { year, month, day } = parseDayKey(value);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

export function makeDayKey(year: number, month: number, day: number): string {
  const probe = new Date(Date.UTC(year, month - 1, day));
  return `${probe.getUTCFullYear()}-${pad(probe.getUTCMonth() + 1)}-${pad(probe.getUTCDate())}`;
}

export function addDays(key: string, amount: number): string {
  const { year, month, day } = parseDayKey(key);
  return makeDayKey(year, month, day + amount);
}

/** Moves by whole months and keeps the day when the target month has it, else its last day. */
export function addMonths(key: string, amount: number): string {
  const { year, month, day } = parseDayKey(key);
  const target = new Date(Date.UTC(year, month - 1 + amount, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return makeDayKey(target.getUTCFullYear(), target.getUTCMonth() + 1, Math.min(day, last));
}

/** 0 = Monday … 6 = Sunday */
export function weekdayIndex(key: string): number {
  const { year, month, day } = parseDayKey(key);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

export function startOfWeek(key: string): string {
  return addDays(key, -weekdayIndex(key));
}

export function weekDays(key: string): string[] {
  const monday = startOfWeek(key);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function monthStart(key: string): string {
  const { year, month } = parseDayKey(key);
  return makeDayKey(year, month, 1);
}

export function sameMonth(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

export interface GridDay {
  key: string;
  inMonth: boolean;
}

/** The weeks that cover a month, Monday first: always 5 or 6 rows. */
export function buildMonthGrid(year: number, month: number): GridDay[][] {
  const first = makeDayKey(year, month, 1);
  const monthPrefix = first.slice(0, 7);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const offset = weekdayIndex(first);
  const rows = Math.max(5, Math.ceil((offset + daysInMonth) / 7));
  const start = addDays(first, -offset);
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: 7 }, (_, col) => {
      const key = addDays(start, row * 7 + col);
      return { key, inMonth: key.startsWith(monthPrefix) };
    }),
  );
}

/** The first and last day shown by the month grid, so a query can cover the whole visible range. */
export function visibleRange(year: number, month: number): { from: string; to: string } {
  const grid = buildMonthGrid(year, month);
  return { from: grid[0]![0]!.key, to: grid[grid.length - 1]![6]!.key };
}

export function hhmm(date: Date): string {
  const shifted = new Date(date.getTime() + HCM_OFFSET_MS);
  return `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/** Whole calendar days from one day to another (negative when it is in the past). */
export function daysBetween(fromKey: string, toKey: string): number {
  const a = parseDayKey(fromKey);
  const b = parseDayKey(toKey);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS);
}

/** Midnight (UTC+7) at the start of a day key, as a Date. */
export function dayStart(key: string): Date {
  const { year, month, day } = parseDayKey(key);
  return new Date(Date.UTC(year, month - 1, day) - HCM_OFFSET_MS);
}
