import { useTranslations } from "next-intl";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { msg, type MessageKey } from "@/i18n/message";
import { OPTIONS, type ChoicePreferences, type Preferences } from "../preferences";

type PreferenceChoiceProps<K extends keyof ChoicePreferences> = {
  name: K;
  legend: MessageKey;
  labels: Record<ChoicePreferences[K], { label: MessageKey; description?: MessageKey }>;
  value: ChoicePreferences[K];
  onChange: (patch: Partial<Preferences>, message: string) => void;
};

/** One setting as a single-choice group; options come from the preference definition. */
export function PreferenceChoice<K extends keyof ChoicePreferences>({ name, legend, labels, value, onChange }: PreferenceChoiceProps<K>) {
  const t = useTranslations();
  const options = (OPTIONS[name] as unknown as readonly ChoicePreferences[K][]).map((option) => {
    const { label, description } = labels[option];
    return { value: option, label: t(label), description: description ? t(description) : undefined };
  });
  return (
    <RadioGroup
      legend={t(legend)}
      name={`setting-${name}`}
      options={options}
      value={value}
      requirementNote={false}
      onChange={(next) =>
        onChange({ [name]: next } as Partial<Preferences>, msg("settings.valueSet", { setting: msg(legend), value: msg(labels[next as ChoicePreferences[K]].label) }))
      }
    />
  );
}
