import type { Preferences } from "../preferences";
import { PreferenceChoice } from "./PreferenceChoice";
import { SettingsSection } from "./SettingsSection";

export type SectionProps = {
  preferences: Preferences;
  onChange: (patch: Partial<Preferences>, message: string) => void;
};

export function AppearanceSection({ preferences, onChange }: SectionProps) {
  return (
    <SettingsSection id="appearance" title="Appearance">
      <PreferenceChoice
        name="theme"
        legend="Theme"
        value={preferences.theme}
        onChange={onChange}
        labels={{
          light: { label: "Light" },
          dark: { label: "Dark" },
          system: { label: "System", description: "Follows your device." },
        }}
      />
    </SettingsSection>
  );
}
