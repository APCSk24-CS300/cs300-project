"use client";

import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Select, type SelectOption } from "@/components/ui/Select";
import { toUserMessage } from "@/libs/error-messages";
import { useOrganizations, useSemesters } from "@/features/admin-lookups/hooks/useLookups";
import { organizationLabel, semesterLabel } from "@/features/admin-lookups/types/admin-lookups";
import type { Resource } from "@/hooks/useAsyncResource";

interface LookupSelectProps<T> {
  label: string;
  /** Which list this is; picks the wording of its states. */
  noun: "semesters" | "organizations";
  resource: Resource<T[]>;
  toOption: (item: T) => SelectOption;
  value: string;
  onChange: (value: string) => void;
  /** First option meaning "no filter" (for an optional select). Omit for a required one. */
  allLabel?: string;
  required?: boolean;
  hideRequirementBadge?: boolean;
  hint?: string;
  error?: string;
}

/**
 * A select whose options come from a lookup (D-021). It always shows one of four distinct states: loading, empty, error
 * with retry (and a permission message for 403), or the options. There is no typed fallback: when the list cannot be loaded
 * the field says so and offers a retry.
 */
export function LookupSelect<T>({ label, noun, resource, toOption, value, onChange, allLabel, required, hideRequirementBadge, hint, error }: LookupSelectProps<T>) {
  const tm = useMessage();
  const t = useTranslations("lookups");
  if (resource.status === "error" || resource.status === "forbidden") {
    const message = resource.status === "forbidden" ? t(`${noun}.forbidden`) : t(`${noun}.failed`, { reason: tm(toUserMessage(resource.error, "load")) });
    return (
      <div role="group" aria-label={label} className="flex flex-col gap-1.5">
        <span className="text-[0.9375rem] font-medium text-text">{label}</span>
        <p role="alert" className="text-sm text-danger">{message}</p>
        {resource.status === "error" ? (
          <div>
            <Button type="button" size="sm" variant="outline" onClick={resource.retry}>{t("tryAgain")}</Button>
          </div>
        ) : null}
      </div>
    );
  }

  const loading = resource.status === "loading";
  const items = resource.data ?? [];
  const empty = !loading && items.length === 0;
  const options = items.map(toOption);
  const placeholder = loading ? t(`${noun}.loading`) : empty ? t(`${noun}.empty`) : allLabel;

  return (
    <FormField label={label} size="comfortable" required={required} hideRequirementBadge={hideRequirementBadge} hint={hint} error={error}>
      <Select value={value} onChange={(e) => onChange(e.target.value)} options={options} placeholder={placeholder ?? t("select")} disabled={loading || empty} aria-busy={loading} />
    </FormField>
  );
}

type SelectProps = Omit<LookupSelectProps<never>, "resource" | "toOption" | "noun" | "label"> & { label?: string; enabled?: boolean };

/** Semester select: every semester, newest first, the current one marked. The value is the semester id. */
export function SemesterSelect({ label, enabled = true, ...rest }: SelectProps) {
  const t = useTranslations("lookups");
  const tm = useMessage();
  const resource = useSemesters(enabled);
  return <LookupSelect label={label ?? t("semester")} noun="semesters" resource={resource} toOption={(s) => ({ value: s.id, label: tm(semesterLabel(s)) })} {...rest} />;
}

/** Organization select: every organization by name, inactive ones marked. The value is the organization id. */
export function OrganizationSelect({ label, enabled = true, ...rest }: SelectProps) {
  const t = useTranslations("lookups");
  const tm = useMessage();
  const resource = useOrganizations(enabled);
  return <LookupSelect label={label ?? t("organization")} noun="organizations" resource={resource} toOption={(o) => ({ value: o.id, label: tm(organizationLabel(o)) })} {...rest} />;
}
