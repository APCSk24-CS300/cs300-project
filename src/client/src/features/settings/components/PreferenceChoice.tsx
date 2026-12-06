import { RadioGroup } from "@/components/ui/RadioGroup";
import { OPTIONS, type Preferences } from "../preferences";

type PreferenceChoiceProps<K extends keyof Preferences> = {
  name: K;
  legend: string;
  labels: Record<Preferences[K], { label: string; description?: string }>;
  value: Preferences[K];
  onChange: (patch: Partial<Preferences>, message: string) => void;
};

/** One setting as a single-choice group; options come from the preference definition. */
export function PreferenceChoice<K extends keyof Preferences>({ name, legend, labels, value, onChange }: PreferenceChoiceProps<K>) {
  const options = (OPTIONS[name] as unknown as readonly Preferences[K][]).map((option) => ({ value: option, ...labels[option] }));
  return (
    <RadioGroup
      legend={legend}
      name={`setting-${name}`}
      options={options}
      value={value}
      requirementNote={false}
      onChange={(next) => onChange({ [name]: next } as Partial<Preferences>, `${legend} set to ${labels[next as Preferences[K]].label}.`)}
    />
  );
}
