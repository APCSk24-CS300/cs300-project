"use client";

import { useLocale, useTranslations } from "next-intl";
import { LOCALES, LOCALE_NAMES } from "@/i18n/config";
import { useChangeLocale } from "@/i18n/useChangeLocale";
import { cn } from "@/libs/cn";

/** The compact language choice of public pages, so guests can switch before signing in (FR-003). */
export function LanguageSwitcher({ className }: { className?: string }) {
  const t = useTranslations("language");
  const locale = useLocale();
  const change = useChangeLocale();
  return (
    <div role="group" aria-label={t("switcherLabel")} className={cn("inline-flex shrink-0 items-center gap-0.5 rounded-pill border border-divider bg-surface p-0.5", className)}>
      {LOCALES.map((value) => (
        <button
          key={value}
          type="button"
          lang={value}
          aria-label={`${LOCALE_NAMES[value]} (${value.toUpperCase()})`}
          aria-pressed={locale === value}
          onClick={() => {
            if (locale !== value) change(value);
          }}
          className={cn(
            "inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-pill px-2 text-xs font-bold uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
            locale === value ? "bg-primary text-on-primary" : "text-text-muted hover:bg-surface-muted hover:text-heading",
          )}
        >
          {value}
        </button>
      ))}
    </div>
  );
}
