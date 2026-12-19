"use client";

import { useTranslations } from "next-intl";
import type { PermissionOption } from "@/features/admin-users/types/admin-users";

type PermissionChecklistProps = {
  /** Group name read by screen readers. */
  legend: string;
  /** Only the permissions the role can hold; nothing else is ever offered (spec 008 FR-007). */
  allowed: PermissionOption[];
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
};

export function PermissionChecklist({ legend, allowed, selected, onChange, disabled }: PermissionChecklistProps) {
  const t = useTranslations("adminUsers.change");
  if (allowed.length === 0) {
    return <p className="text-[0.9375rem] text-text-muted">{t("noPermissions")}</p>;
  }
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <fieldset className="flex flex-col gap-2.5" disabled={disabled}>
      <legend className="sr-only">{legend}</legend>
      {allowed.map((p) => (
        <label key={p.id} className="flex cursor-pointer items-start gap-3 text-[0.9375rem] text-text">
          <input type="checkbox" className="mt-1 size-4 accent-primary" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
          <span>
            {p.description || p.code} <span className="font-mono text-[0.8125rem] text-text-muted">({p.code})</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
