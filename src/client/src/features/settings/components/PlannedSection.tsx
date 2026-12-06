import { PlannedList, type Planned } from "./PlannedItem";
import { SettingsSection } from "./SettingsSection";

const PLANNED: Planned[] = [
  { name: "Language", detail: "Vietnamese or English." },
  { name: "Notifications", detail: "The kinds of notice for your role, in the app and by email." },
  { name: "Activity preferences", detail: "Categories and faculties you are interested in, and calendar export." },
  { name: "AI Assistant history", detail: "Controls for your past conversations." },
  { name: "Active sessions", detail: "See where you are signed in and sign out everywhere." },
];

export function PlannedSection() {
  return (
    <SettingsSection id="planned" title="Planned" description="These are not available yet.">
      <PlannedList items={PLANNED} />
    </SettingsSection>
  );
}
