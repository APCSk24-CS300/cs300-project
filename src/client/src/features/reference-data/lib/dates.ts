/** Vietnam calendar days (YYYY-MM-DD) as whole day numbers, so bars on a timeline can be placed by subtraction. */
const DAY_MS = 86_400_000;

export const dayNumber = (iso: string): number => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);

export function addDays(iso: string, days: number): string {
  return new Date((dayNumber(iso) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** 14/09/2026 (vi) or 14 Sep 2026 (en); a missing day is "—". */
export function formatDay(iso: string | null, locale: string): string {
  if (!iso) return "—";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale === "en" ? "en-GB" : "vi-VN", { day: "2-digit", month: locale === "en" ? "short" : "2-digit", year: "numeric", timeZone: "UTC" });
}
