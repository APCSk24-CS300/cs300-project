import { useTranslations } from "next-intl";
import { useId } from "react";
import { useMessage } from "@/i18n/useMessage";
import { cn } from "@/libs/cn";

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
}

type RadioGroupProps = {
  legend: string;
  name: string;
  options: RadioOption[];
  value: string | undefined;
  onChange: (value: string) => void;
  required?: boolean;
  /** Hides the "Required" / "Optional" note, for choices that always have a value (Settings). */
  requirementNote?: boolean;
  error?: string;
  className?: string;
};

/** Single-choice group (fieldset/legend). Used for the one-role rule (FR-031). */
export function RadioGroup({ legend, name, options, value, onChange, required = false, requirementNote = true, error, className }: RadioGroupProps) {
  const t = useTranslations("common");
  const tm = useMessage();
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;

  return (
    <fieldset
      className={cn("flex flex-col gap-2", className)}
      aria-describedby={errorId}
      aria-invalid={error ? true : undefined}
    >
      <legend className="mb-1.5 flex w-full items-baseline justify-between gap-3 text-[0.9375rem] font-semibold text-heading">
        <span>{legend}</span>
        {requirementNote ? <span className="text-[0.8125rem] font-normal text-text-muted">{required ? t("required") : t("optional")}</span> : null}
      </legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {options.map((option) => {
          const optionId = `${id}-${option.value}`;
          const checked = value === option.value;
          return (
            <label
              key={option.value}
              htmlFor={optionId}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-2xl border-2 px-4 py-3.5 text-[0.9375rem] transition-[border-color,background-color,box-shadow,scale] active:scale-[0.99]",
                checked ? "border-primary bg-info-surface text-primary shadow-card" : "border-border text-heading hover:border-primary",
              )}
            >
              <input
                id={optionId}
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                className="mt-1 accent-primary"
              />
              <span>
                <span className="block font-semibold">{option.label}</span>
                {option.description ? <span className="mt-0.5 block text-[0.8125rem] leading-snug text-text-muted">{option.description}</span> : null}
              </span>
            </label>
          );
        })}
      </div>
      {error ? (
        <p id={errorId} className="text-sm text-danger">
          {tm(error)}
        </p>
      ) : null}
    </fieldset>
  );
}
