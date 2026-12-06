import type { SectionProps } from "./AppearanceSection";
import { PlannedList } from "./PlannedItem";
import { PreferenceChoice } from "./PreferenceChoice";
import { SettingsSection } from "./SettingsSection";

export function DateTimeSection({ preferences, onChange }: SectionProps) {
  return (
    <SettingsSection id="date-time" title="Date and time" description="Dates and times are shown in Vietnam time (UTC+7).">
      <PlannedList
        items={[
          { name: "Date format", detail: "In use: dd/MM/yyyy." },
          { name: "Time format", detail: "In use: 24-hour." },
        ]}
      />
      <PreferenceChoice
        name="weekStart"
        legend="First day of week"
        value={preferences.weekStart}
        onChange={onChange}
        labels={{ monday: { label: "Monday" }, sunday: { label: "Sunday" } }}
      />
      <p className="-mt-3 text-sm text-text-muted">Kept for calendar views. No screen uses it yet.</p>
    </SettingsSection>
  );
}
