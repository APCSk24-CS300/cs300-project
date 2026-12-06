"use client";

import { msg } from "@/i18n/message";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { CheckIcon } from "@/components/icons/NavIcons";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { cn } from "@/libs/cn";
import { useForbidden } from "@/hooks/useForbidden";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import type { RoleCode } from "@/libs/roles";
import { useFaculties } from "@/features/admin-users/hooks/useFaculties";
import { useCreateAccount } from "@/features/admin-users/hooks/useCreateAccount";
import { cryptoDigits, generateTemporaryPassword } from "@/features/admin-users/lib/temporary-password";
import {
  AccountFieldsSchema,
  type AccountFields,
  type AccountFieldsInput,
} from "@/features/admin-users/schema/new-account.schema";
import type { CreatedAccount } from "@/features/admin-users/types/admin-users";
import { AccountForm } from "@/features/admin-users/components/AccountForm";
import { AccountResult } from "@/features/admin-users/components/AccountResult";
import { AccountReview } from "@/features/admin-users/components/AccountReview";

type Step = "form" | "review" | "result";

const DEFAULTS: AccountFieldsInput = {
  email: "",
  fullName: "",
  role: "student",
  phoneNumber: "",
  studentNumber: "",
  facultyId: "",
};

const FORM_FIELDS = new Set(["email", "fullName", "role", "phoneNumber", "studentNumber", "facultyId"]);

/** Random digits per role, fixed for one creation session (FR-036a). */
function newDigits(): Record<RoleCode, string> {
  return { student: cryptoDigits(4), manager: cryptoDigits(4), administrator: cryptoDigits(4) };
}

/** UC-29 subset: form → review → confirm → result, with A2/A6/A9/A11 (data-model §3.2). */
export function CreateAccountWizard() {
  const t = useTranslations("adminUsers.wizard");
  const router = useRouter();
  const forbidden = useForbidden();
  const faculties = useFaculties();
  const { submit, pending } = useCreateAccount();
  const form = useForm<AccountFieldsInput, unknown, AccountFields>({
    resolver: zodResolver(AccountFieldsSchema),
    defaultValues: DEFAULTS,
  });
  const [step, setStep] = useState<Step>("form");
  const [fields, setFields] = useState<AccountFields | null>(null);
  const [override, setOverride] = useState<string | null>(null);
  // The reviewed permission set, kept per role: choosing another role starts again from its default.
  const [selection, setSelection] = useState<{ role: RoleCode; ids: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tm = useMessage();
  const [created, setCreated] = useState<CreatedAccount | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  // Read during render so react-hook-form tracks it (its formState is a subscription proxy).
  const { isDirty } = form.formState;

  // Random digits stay the same within one creation session unless the role changes (FR-036a).
  const [digitsByRole, setDigitsByRole] = useState<Record<RoleCode, string>>(newDigits);

  const generatedPassword = useMemo(() => {
    if (!fields) return "";
    const digits = digitsByRole[fields.role];
    return generateTemporaryPassword(fields, (n) => digits.slice(0, n));
  }, [fields, digitsByRole]);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  if (forbidden.isForbidden || faculties.status === "forbidden") {
    return <ForbiddenView dashboardHref="/admin/dashboard" />;
  }

  const leave = () => router.push("/admin/users");
  const requestCancel = () => {
    if (isDirty || step === "review") {
      setConfirmDiscard(true);
    } else {
      leave();
    }
  };

  const review = form.handleSubmit((values) => {
    const cleaned: AccountFields =
      values.role === "student" ? values : { ...values, studentNumber: "", facultyId: "" };
    setFields(cleaned);
    setError(null);
    setStep("review");
  });

  const confirm = async () => {
    if (!fields || selection?.role !== fields.role) return;
    const temporaryPassword = override ?? generatedPassword;
    setError(null);
    try {
      const account = await submit({
        ...fields,
        temporaryPassword,
        passwordOverridden: override !== null,
        permissionIds: selection.ids,
      });
      setCreated({ account, temporaryPassword });
      setStep("result");
    } catch (err) {
      if (forbidden.handleError(err)) return;
      const fieldErrors = isApiError(err) ? Object.entries(err.fieldErrors) : [];
      const formFieldErrors = fieldErrors.filter(([field]) => FORM_FIELDS.has(field) && field !== "role");
      // Field problems (duplicate email/student number, invalid input): back to the form, input kept.
      if (formFieldErrors.length > 0) {
        for (const [field, message] of formFieldErrors) {
          form.setError(field as keyof AccountFieldsInput, { message });
        }
        setError(
          isApiError(err) && err.code === "DUPLICATE_VALUE"
            ? msg("adminUsers.wizard.duplicate")
            : toUserMessage(err, "createAccount"),
        );
        setStep("form");
        return;
      }
      // A6 / A9 / A11: stay on review, keep everything, allow retry.
      setError(toUserMessage(err, "createAccount"));
    }
  };

  const reset = () => {
    form.reset(DEFAULTS);
    setFields(null);
    setOverride(null);
    setSelection(null);
    setError(null);
    setCreated(null);
    setDigitsByRole(newDigits());
    setStep("form");
  };

  const steps: { id: Step; label: string }[] = [
    { id: "form", label: t("details") },
    { id: "review", label: t("review") },
    { id: "result", label: t("result") },
  ];
  const activeIndex = steps.findIndex((s) => s.id === step);

  return (
    <div className="rounded-2xl border border-divider bg-surface p-6 shadow-xs sm:p-8">
      <ol className="mb-6 flex items-center gap-2 border-b border-divider pb-5 text-sm font-semibold" aria-label={t("steps")}>
        {steps.map((s, i) => {
          const isCurrent = step === s.id;
          const isCompleted = i < activeIndex;
          return (
            <li
              key={s.id}
              aria-current={isCurrent ? "step" : undefined}
              className="flex flex-1 items-center gap-2 last:flex-none"
            >
              <span
                className={cn(
                  "inline-flex items-center gap-2 rounded-pill px-3 py-1.5 transition-colors",
                  isCurrent
                    ? "bg-primary text-on-primary shadow-xs"
                    : isCompleted
                      ? "bg-success/10 text-success"
                      : "bg-surface-muted text-text-muted",
                )}
              >
                {isCompleted ? (
                  <CheckIcon className="size-3.5 shrink-0" />
                ) : (
                  <span className="tabular-nums">{i + 1}.</span>
                )}
                <span>{s.label}</span>
              </span>
              {i < steps.length - 1 ? <span aria-hidden="true" className="hidden h-px flex-1 bg-divider sm:block" /> : null}
            </li>
          );
        })}
      </ol>

      {step === "form" ? (
        <>
          {error ? (
            <div ref={errorRef} tabIndex={-1} role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-surface px-4 py-3 text-sm text-danger">
              {tm(error)}
            </div>
          ) : null}
          <AccountForm form={form} faculties={faculties} onReview={review} onCancel={requestCancel} />
        </>
      ) : null}

      {step === "review" && fields ? (
        <AccountReview
          fields={fields}
          faculties={faculties.data ?? []}
          generatedPassword={generatedPassword}
          override={override}
          onOverrideChange={setOverride}
          permissionIds={selection?.role === fields.role ? selection.ids : null}
          onPermissionIdsChange={(ids) => setSelection({ role: fields.role, ids })}
          error={tm(error)}
          errorRef={errorRef}
          submitting={pending}
          onBack={() => {
            setError(null);
            setStep("form");
          }}
          onCancel={requestCancel}
          onConfirm={confirm}
        />
      ) : null}

      {step === "result" && created ? <AccountResult created={created} onCreateAnother={reset} /> : null}

      <ConfirmDialog
        open={confirmDiscard}
        title={t("discardQuestion")}
        confirmLabel={t("discard")}
        confirmVariant="danger"
        cancelLabel={t("keep")}
        onConfirm={() => {
          setConfirmDiscard(false);
          leave();
        }}
        onCancel={() => setConfirmDiscard(false)}
      >
        {t("discardBody")}
      </ConfirmDialog>
    </div>
  );
}
