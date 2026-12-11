import { useTranslations } from "next-intl";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { msg } from "@/i18n/message";
import { OPTIONS, type Preferences } from "../preferences";
import { PreferenceChoice } from "./PreferenceChoice";
import { SettingsSection } from "./SettingsSection";

export type SectionProps = {
  preferences: Preferences;
  onChange: (patch: Partial<Preferences>, message: string) => void;
};

export function AppearanceSection({ preferences, onChange }: SectionProps) {
  const t = useTranslations("settings");
  const theme = preferences.theme;
  const themeHint = theme === "blossom" ? t("theme.blossomHint")
    : theme === "mint" ? t("theme.mintHint")
    : theme === "system" ? t("theme.systemHint") : undefined;
  return (
    <SettingsSection id="appearance" title={t("sections.appearance")}>
      <FormField label={t("theme.legend")} hideRequirementBadge hint={themeHint} className="w-full sm:max-w-xs">
        <Select
          name="setting-theme"
          value={theme}
          options={OPTIONS.theme.map((value) => ({ value, label: t(`theme.${value}`) }))}
          onChange={(event) => {
            const next = OPTIONS.theme.find((value) => value === event.currentTarget.value);
            if (next === undefined) return;
            onChange({ theme: next }, msg("settings.valueSet", {
              setting: msg("settings.theme.legend"), value: msg(`settings.theme.${next}`),
            }));
          }}
        />
      </FormField>
      <PreferenceChoice
        name="textSize"
        legend="settings.textSize.legend"
        value={preferences.textSize}
        onChange={onChange}
        labels={{ small: { label: "settings.textSize.small" }, default: { label: "settings.textSize.default" }, large: { label: "settings.textSize.large" } }}
      />
      <Switch
        label={t("motion.label")}
        description={t("motion.hint")}
        checked={preferences.motion === "reduce"}
        onChange={(on) => onChange({ motion: on ? "reduce" : "system" }, msg(on ? "settings.motion.on" : "settings.motion.off"))}
      />
      <PreferenceChoice
        name="density"
        legend="settings.density.legend"
        value={preferences.density}
        onChange={onChange}
        labels={{
          comfortable: { label: "settings.density.comfortable" },
          compact: { label: "settings.density.compact", description: "settings.density.compactHint" },
        }}
      />
    </SettingsSection>
  );
}
