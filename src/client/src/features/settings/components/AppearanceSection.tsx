import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/Switch";
import { msg } from "@/i18n/message";
import type { Preferences } from "../preferences";
import { PreferenceChoice } from "./PreferenceChoice";
import { SettingsSection } from "./SettingsSection";

export type SectionProps = {
  preferences: Preferences;
  onChange: (patch: Partial<Preferences>, message: string) => void;
};

export function AppearanceSection({ preferences, onChange }: SectionProps) {
  const t = useTranslations("settings");
  return (
    <SettingsSection id="appearance" title={t("sections.appearance")}>
      <PreferenceChoice
        name="theme"
        legend="settings.theme.legend"
        value={preferences.theme}
        onChange={onChange}
        labels={{
          light: { label: "settings.theme.light" },
          dark: { label: "settings.theme.dark" },
          blossom: { label: "settings.theme.blossom", description: "settings.theme.blossomHint" },
          mint: { label: "settings.theme.mint", description: "settings.theme.mintHint" },
          system: { label: "settings.theme.system", description: "settings.theme.systemHint" },
        }}
      />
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
