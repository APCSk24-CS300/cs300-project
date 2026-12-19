"use client";

import { useMessage } from "@/i18n/useMessage";
import { msg } from "@/i18n/message";
import { useTranslations } from "next-intl";
import { Controller, useWatch, type UseFormReturn } from "react-hook-form";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { TextInput } from "@/components/ui/TextInput";
import { ROLE_CODES, ROLE_LABEL } from "@/libs/roles";
import type { AccountFieldsInput } from "@/features/admin-users/schema/new-account.schema";
import type { Resource } from "@/hooks/useAsyncResource";
import type { Faculty } from "@/features/admin-users/types/admin-users";

type AccountFormProps = {
  form: UseFormReturn<AccountFieldsInput>;
  faculties: Resource<Faculty[]>;
  onReview: () => void;
  onCancel: () => void;
};

const ROLE_DESCRIPTION: Record<(typeof ROLE_CODES)[number], string> = {
  student: msg("adminUsers.roleDescription.student"),
  manager: msg("adminUsers.roleDescription.manager"),
  administrator: msg("adminUsers.roleDescription.administrator"),
};

/** UC-29 steps 3–4: one account, exactly one role (FR-030, FR-031). */
export function AccountForm({ form, faculties, onReview, onCancel }: AccountFormProps) {
  const tText = useTranslations("adminUsers.form");
  const t = useTranslations("adminUsers.form");
  const tRoot = useTranslations();
  const tm = useMessage();
  const { register, control, formState, clearErrors } = form;
  const errors = formState.errors;
  const role = useWatch({ control, name: "role" });
  const isStudent = role === "student";
  const facultiesReady = faculties.status === "success";

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onReview();
      }}
      className="flex flex-col gap-5"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label={t("email")} size="comfortable" required error={errors.email?.message}>
          <TextInput type="email" autoComplete="off" {...register("email")} />
        </FormField>
        <FormField label={t("fullName")} size="comfortable" required error={errors.fullName?.message}>
          <TextInput autoComplete="off" {...register("fullName")} />
        </FormField>
      </div>

      <Controller
        control={control}
        name="role"
        render={({ field }) => (
          <RadioGroup
            legend={t("role")}
            name="role"
            required
            options={ROLE_CODES.map((code) => ({ value: code, label: tRoot(ROLE_LABEL[code]), description: tm(ROLE_DESCRIPTION[code]) }))}
            value={field.value}
            onChange={(value) => {
              field.onChange(value);
              // Student fields are dropped for other roles; clear their stale errors.
              if (value !== "student") clearErrors(["studentNumber", "facultyId"]);
            }}
            error={errors.role?.message}
          />
        )}
      />

      <FormField label={t("phone")} size="comfortable" error={errors.phoneNumber?.message}>
        <TextInput type="tel" autoComplete="off" {...register("phoneNumber")} />
      </FormField>

      {isStudent ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label={t("studentNumber")} size="comfortable" required error={errors.studentNumber?.message}>
            <TextInput autoComplete="off" {...register("studentNumber")} />
          </FormField>
          {faculties.status === "loading" ? (
            <div className="flex flex-col gap-1.5" role="status" aria-busy="true">
              <span className="text-[0.9375rem] font-semibold text-heading">{tText("faculty")}</span>
              <Skeleton className="h-12 w-full rounded-2xl" />
              <span className="sr-only">{tText("loadingFaculties")}</span>
            </div>
          ) : faculties.status === "success" ? (
            <FormField label={tText("faculty")} size="comfortable" required error={errors.facultyId?.message}>
              <Select
                placeholder={t("chooseFaculty")}
                options={(faculties.data ?? []).map((f) => ({ value: f.id, label: f.name }))}
                {...register("facultyId")}
              />
            </FormField>
          ) : (
            <div className="flex flex-col gap-1.5">
              <span className="text-[0.9375rem] font-semibold text-heading">{tText("faculty")}</span>
              <p role="alert" className="text-sm text-danger">
                {tText("facultiesFailed")}
              </p>
              <Button variant="white" size="sm" onClick={faculties.retry}>
                {tText("retry")}
              </Button>
            </div>
          )}
        </div>
      ) : null}

      <div className="flex flex-wrap justify-end gap-3 border-t border-divider pt-5">
        <Button variant="ghost" onClick={onCancel}>
          {tText("cancel")}
        </Button>
        <Button type="submit" disabled={isStudent && !facultiesReady}>
          {tText("review")}
        </Button>
      </div>
    </form>
  );
}
