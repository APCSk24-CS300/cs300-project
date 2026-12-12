/** Interface languages (specs/009-i18n). The `locale` cookie is the only source of truth. */
export const LOCALES = ["en", "vi"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "vi";
export const LOCALE_COOKIE = "locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export const TIME_ZONE = "Asia/Ho_Chi_Minh";

/** Each language is named in itself, so a reader can find their own. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", vi: "Tiếng Việt" };

/** Tags for `Intl`. English stays `en-GB`: numeric dates are dd/MM/yyyy (NFR-LOC-04). */
export const INTL_TAG: Record<Locale, string> = { en: "en-GB", vi: "vi-VN" };

export function parseLocale(value: unknown): Locale {
  return (LOCALES as readonly unknown[]).includes(value) ? (value as Locale) : DEFAULT_LOCALE;
}
