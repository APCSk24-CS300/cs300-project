"use client";

import { useLocale, useTranslations } from "next-intl";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { LOCALES, LOCALE_NAMES, parseLocale } from "@/i18n/config";
import { msg } from "@/i18n/message";
import { useChangeLocale } from "@/i18n/useChangeLocale";
import { SettingsSection } from "./SettingsSection";

/** UC-08: the interface language of this browser, applied as it is chosen (specs/009-i18n, FR-002). */
export function LanguageSection({ onChanged }: { onChanged: (message: string) => void }) {
  const t = useTranslations("language");
  const locale = useLocale();
  const change = useChangeLocale();
  return (
    <SettingsSection id="language" title={t("label")} description={t("description")}>
      <RadioGroup
        legend={t("label")}
        name="setting-language"
        requirementNote={false}
        options={LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value] }))}
        value={locale}
        onChange={(next) => {
          const chosen = parseLocale(next);
          change(chosen);
          onChanged(msg("language.changed", { name: LOCALE_NAMES[chosen] }));
        }}
      />
    </SettingsSection>
  );
}
