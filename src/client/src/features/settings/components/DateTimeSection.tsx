import { useTranslations } from "next-intl";
import type { SectionProps } from "./AppearanceSection";
import { PlannedList } from "./PlannedItem";
import { PreferenceChoice } from "./PreferenceChoice";
import { SettingsSection } from "./SettingsSection";

export function DateTimeSection({ preferences, onChange }: SectionProps) {
  const t = useTranslations("settings");
  return (
    <SettingsSection id="date-time" title={t("sections.dateTime")} description={t("dateTime.description")}>
      <PlannedList
        items={[
          { name: t("dateTime.dateFormat"), detail: t("dateTime.dateFormatDetail") },
          { name: t("dateTime.timeFormat"), detail: t("dateTime.timeFormatDetail") },
        ]}
      />
      <PreferenceChoice
        name="weekStart"
        legend="settings.dateTime.weekStart"
        value={preferences.weekStart}
        onChange={onChange}
        labels={{ monday: { label: "settings.dateTime.monday" }, sunday: { label: "settings.dateTime.sunday" } }}
      />
      <p className="-mt-3 text-sm text-text-muted">{t("dateTime.weekStartNote")}</p>
    </SettingsSection>
  );
}
