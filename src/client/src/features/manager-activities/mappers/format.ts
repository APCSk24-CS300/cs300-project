import { DEFAULT_LOCALE, INTL_TAG, type Locale } from "@/i18n/config";
import { msg } from "@/i18n/message";
const OPTIONS: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" };
const FORMATS: Record<Locale, Intl.DateTimeFormat> = { en: new Intl.DateTimeFormat(INTL_TAG.en, OPTIONS), vi: new Intl.DateTimeFormat(INTL_TAG.vi, OPTIONS) };

/** A date and time in Vietnam time for display, or an em dash when there is none. */
export function vnDateTime(iso: string | null | undefined, locale: Locale = DEFAULT_LOCALE): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "—" : FORMATS[locale].format(new Date(t));
}

/** `3 / 30`, or `3 / unlimited`. */
export function seats(confirmed: number, capacity: number | null | undefined): string {
  return capacity === null || capacity === undefined ? msg("managerActivities.format.unlimitedSeats", { count: String(confirmed) }) : `${confirmed} / ${capacity}`;
}

const ORGANIZATION_TYPE_LABEL: Record<string, string> = {
  club: msg("managerActivities.format.club"),
  faculty: msg("managerActivities.format.faculty"),
  department: msg("managerActivities.format.department"),
  student_affairs_office: msg("managerActivities.format.office"),
};

/** An organization in the owning-organization select: its name and what kind of unit it is, so a faculty and a club of the same name differ. */
export function organizationOptionLabel(o: { name: string; type: string }): string {
  return msg("managerActivities.format.organization", { name: o.name, type: ORGANIZATION_TYPE_LABEL[o.type] ?? o.type });
}
