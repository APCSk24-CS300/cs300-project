import { useTranslations } from "next-intl";
import { PlannedList } from "./PlannedItem";
import { SettingsSection } from "./SettingsSection";

const PLANNED = ["notifications", "activityPreferences", "assistantHistory", "sessions"] as const;

export function PlannedSection() {
  const t = useTranslations("settings");
  return (
    <SettingsSection id="planned" title={t("sections.planned")} description={t("planned.description")}>
      <PlannedList items={PLANNED.map((id) => ({ name: t(`planned.${id}`), detail: t(`planned.${id}Detail`) }))} />
    </SettingsSection>
  );
}
