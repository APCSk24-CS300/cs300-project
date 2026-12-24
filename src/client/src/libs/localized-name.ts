/** Locales that reference data has names for (specs/011). A new locale adds a field to `Names` and an entry here. */
export const NAME_LOCALES = ["vi", "en"] as const;
export type NameLocale = (typeof NAME_LOCALES)[number];

export type Names = Partial<Record<NameLocale, string | null | undefined>>;

const FALLBACK: readonly NameLocale[] = ["vi", "en"];

/**
 * The name to show for a bilingual item: the preferred locale, then vi, then en, then the code, then a legacy name.
 * The one place that knows the order; every list, picker and label of the reference data goes through it.
 * @example <caption>Usage</caption>
 * localizedName({ vi: "Cơ sở Linh Trung", en: "Linh Trung Campus" }, "en", "LT"); // "Linh Trung Campus"
 */
export function localizedName(names: Names, locale: string, code?: string | null, legacy?: string | null): string {
  const preferred = (NAME_LOCALES as readonly string[]).includes(locale) ? (locale as NameLocale) : "vi";
  for (const candidate of [preferred, ...FALLBACK]) {
    const value = names[candidate];
    if (typeof value === "string" && value.trim()) return value;
  }
  return (code && code.trim()) || legacy || "";
}
