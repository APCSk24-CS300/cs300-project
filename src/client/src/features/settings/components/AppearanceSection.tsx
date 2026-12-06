import { Switch } from "@/components/ui/Switch";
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
          blossom: { label: "Blossom", description: "Soft pastel pink." },
          mint: { label: "Mint", description: "Soft pastel green." },
          system: { label: "System", description: "Follows your device." },
        }}
      />
      <PreferenceChoice
        name="textSize"
        legend="Text size"
        value={preferences.textSize}
        onChange={onChange}
        labels={{ small: { label: "Small" }, default: { label: "Default" }, large: { label: "Large" } }}
      />
      <Switch
        label="Reduce motion"
        description="When off, follows your device setting."
        checked={preferences.motion === "reduce"}
        onChange={(on) => onChange({ motion: on ? "reduce" : "system" }, `Reduce motion turned ${on ? "on" : "off"}.`)}
      />
      <PreferenceChoice
        name="density"
        legend="Density"
        value={preferences.density}
        onChange={onChange}
        labels={{
          comfortable: { label: "Comfortable" },
          compact: { label: "Compact", description: "Tighter rows in tables." },
        }}
      />
    </SettingsSection>
  );
}
