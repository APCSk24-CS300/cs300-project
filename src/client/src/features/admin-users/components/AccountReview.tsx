"use client";

import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useState, type RefObject } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { TextInput } from "@/components/ui/TextInput";
import { ROLE_LABEL } from "@/libs/roles";
import { TemporaryPasswordSchema, type AccountFields } from "@/features/admin-users/schema/new-account.schema";
import type { Faculty } from "@/features/admin-users/types/admin-users";
import { RoleSetReview } from "@/features/admin-users/components/RoleSetReview";

type AccountReviewProps = {
  fields: AccountFields;
  faculties: Faculty[];
  generatedPassword: string;
  override: string | null;
  onOverrideChange: (value: string | null) => void;
  /** The reviewed set; null until the role default has been read. */
  permissionIds: string[] | null;
  onPermissionIdsChange: (ids: string[]) => void;
  error: string | null;
  errorRef: RefObject<HTMLDivElement | null>;
  submitting: boolean;
  onBack: () => void;
  onCancel: () => void;
  onConfirm: () => void;
};

/** UC-29 step 5: everything is shown before saving; nothing is saved yet (FR-032, FR-036a). */
export function AccountReview({
  fields,
  faculties,
  generatedPassword,
  override,
  onOverrideChange,
  permissionIds,
  onPermissionIdsChange,
  error,
  errorRef,
  submitting,
  onBack,
  onCancel,
  onConfirm,
}: AccountReviewProps) {
  const tRoot = useTranslations();
  const t = useTranslations("adminUsers.review");
  const tm = useMessage();
  const [editing, setEditing] = useState(override !== null);
  const overrideCheck = override === null ? null : TemporaryPasswordSchema.safeParse(override);
  const overrideError = overrideCheck && !overrideCheck.success ? overrideCheck.error.issues[0]?.message : undefined;
  const isStudent = fields.role === "student";
  const facultyName = faculties.find((f) => f.id === fields.facultyId)?.name ?? "—";

  const rows: [string, string][] = [
    [t("email"), fields.email],
    [t("fullName"), fields.fullName],
    [t("role"), tRoot(ROLE_LABEL[fields.role])],
    [t("phone"), fields.phoneNumber || "—"],
    ...(isStudent
      ? ([
          [t("studentNumber"), fields.studentNumber],
          [t("faculty"), facultyName],
        ] as [string, string][])
      : []),
  ];

  return (
    <div className="flex flex-col gap-5">
      <p className="text-[0.9375rem] text-text-muted">{t("intro")}</p>
      <dl className="grid gap-4 rounded-2xl border border-divider bg-surface-muted/40 p-5 sm:grid-cols-2">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt className="text-xs font-semibold uppercase tracking-wider text-text-muted">{term}</dt>
            <dd className="mt-1 break-words text-[0.9375rem] font-medium text-heading">{value}</dd>
          </div>
        ))}
      </dl>

      <RoleSetReview key={fields.role} role={fields.role} selected={permissionIds} onChange={onPermissionIdsChange} disabled={submitting} />

      <section aria-labelledby="temp-password-heading" className="rounded-2xl border border-divider bg-surface-muted/40 p-5">
        <h3 id="temp-password-heading" className="text-base font-semibold text-heading">
          {t("temporaryPassword")}
        </h3>
        <p className="mt-1 text-sm text-text-muted">
          {t("mustChange")}
        </p>
        {editing ? (
          <div className="mt-3 flex flex-col gap-2">
            <FormField label={t("temporaryPassword")} size="comfortable" required error={overrideError} hint={t("passwordHint")}>
              <TextInput
                autoComplete="off"
                value={override ?? ""}
                onChange={(e) => onOverrideChange(e.target.value)}
              />
            </FormField>
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onOverrideChange(null);
                  setEditing(false);
                }}
              >
                {t("useGenerated")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <code data-testid="generated-password" className="rounded-lg border border-divider bg-surface px-3 py-1.5 font-mono text-sm font-semibold text-heading">
              {generatedPassword}
            </code>
            <Button
              variant="ghost"
              size="sm"
              className="border border-divider bg-surface hover:bg-surface-muted"
              onClick={() => {
                onOverrideChange(generatedPassword);
                setEditing(true);
              }}
            >
              {t("change")}
            </Button>
          </div>
        )}
      </section>

      {error ? (
        <Alert ref={errorRef} variant="error">
          {tm(error)}
        </Alert>
      ) : null}

      <div className="flex flex-wrap justify-end gap-3 border-t border-divider pt-5">
        <Button variant="ghost" onClick={onCancel} disabled={submitting}>
          {t("cancel")}
        </Button>
        <Button
          variant="ghost"
          className="border border-divider bg-surface hover:bg-surface-muted"
          onClick={onBack}
          disabled={submitting}
        >
          {t("back")}
        </Button>
        <Button onClick={onConfirm} isLoading={submitting} disabled={Boolean(overrideError) || permissionIds === null}>
          {error ? t("retry") : t("confirm")}
        </Button>
      </div>
    </div>
  );
}
