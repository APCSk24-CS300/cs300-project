"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { FormField } from "@/components/ui/FormField";
import { TextInput } from "@/components/ui/TextInput";
import { isApiError } from "@/libs/api-client";
import { msg } from "@/i18n/message";
import type { useChange } from "@/features/admin-users/components/ChangeFeedback";
import type { Removal } from "@/features/reference-data/types/reference-data";

/** The server's problem with one field of the last change, if any. */
export const fieldMessage = (error: unknown, field: string): string | undefined => (isApiError(error) ? error.fieldErrors[field] : undefined);

/** Vietnamese and English name inputs side by side. */
export function NameFields({ vi, en, onVi, onEn, error, enRequired = true }: {
  vi: string; en: string; onVi: (v: string) => void; onEn: (v: string) => void;
  error: (field: string) => string | undefined; enRequired?: boolean;
}) {
  const t = useTranslations("referenceData.common");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField label={t("nameVi")} size="comfortable" required error={error("nameVi")}>
        <TextInput lang="vi" value={vi} onChange={(e) => onVi(e.target.value)} />
      </FormField>
      <FormField label={t("nameEn")} size="comfortable" required={enRequired} error={error("nameEn")}>
        <TextInput lang="en" value={en} onChange={(e) => onEn(e.target.value)} />
      </FormField>
    </div>
  );
}

export function CheckboxField({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-text">
      <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/**
 * Remove-or-deactivate (specs/011): runs the call and returns the message to show — the item was deleted, or it is still
 * used and was deactivated instead. `null` when the change failed (its error is on `change`).
 */
export async function removeNotice(change: ReturnType<typeof useChange>, name: string, call: () => Promise<Removal>): Promise<string | null> {
  const done = await change.run(call);
  if (!done) return null;
  return done.outcome === "deleted" ? msg("referenceData.common.deleted", { name }) : msg("referenceData.common.deactivated", { name, count: done.references });
}
