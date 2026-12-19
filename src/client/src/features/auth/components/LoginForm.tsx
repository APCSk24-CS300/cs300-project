"use client";

import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { TextInput } from "@/components/ui/TextInput";
import { useAuth } from "@/hooks/useAuth";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { getDashboardPath, isPathAllowedForRole } from "@/libs/navigation";
import { CHANGE_PASSWORD_PATH } from "@/libs/route-access";
import { LoginSchema, type LoginSchemaType } from "@/features/auth/schema/login.schema";
import type { CurrentUser } from "@/features/auth/types/auth";

type LoginFormProps = {
  redirectTo?: string;
};

function destinationFor(user: CurrentUser, redirectTo?: string): string {
  if (user.mustChangePassword) {
    return redirectTo && isPathAllowedForRole(redirectTo, user.role)
      ? `${CHANGE_PASSWORD_PATH}?redirectTo=${encodeURIComponent(redirectTo)}`
      : CHANGE_PASSWORD_PATH;
  }
  return redirectTo && isPathAllowedForRole(redirectTo, user.role) ? redirectTo : getDashboardPath(user.role);
}

function MailIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} aria-hidden="true" className="size-4.5">
      <rect x="2.5" y="4.25" width="15" height="11.5" rx="2" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m3.5 5.5 6.5 5 6.5-5" />
    </svg>
  );
}

function InputLockIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} aria-hidden="true" className="size-4.5">
      <rect x="3.5" y="9" width="13" height="8.5" rx="2" />
      <path strokeLinecap="round" d="M6.5 9V6.5a3.5 3.5 0 1 1 7 0V9" />
    </svg>
  );
}

/** UC-01 sign-in form: email + password only (FR-001), all alternative flows A1–A7. */
export default function LoginForm({ redirectTo }: LoginFormProps) {
  const t = useTranslations("auth.login");
  const router = useRouter();
  const { login, status, user } = useAuth();
  const [loginError, setLoginError] = useState<string | null>(null);
  const tm = useMessage();
  const alertRef = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);

  const form = useForm<LoginSchemaType>({
    resolver: zodResolver(LoginSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;

  // A7: already signed in -> own dashboard, without a new session.
  useEffect(() => {
    if ((status === "signedIn" || status === "mustChangePassword") && user && !submitting.current) {
      router.replace(destinationFor(user, redirectTo));
    }
  }, [status, user, redirectTo, router]);

  useEffect(() => {
    if (loginError) alertRef.current?.focus();
  }, [loginError]);

  async function submit({ email, password }: LoginSchemaType) {
    setLoginError(null);
    try {
      const signedIn = await login(email, password);
      router.replace(destinationFor(signedIn, redirectTo));
    } catch (error) {
      if (isApiError(error) && error.code === "VALIDATION_FAILED") {
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          if (field === "email" || field === "password") {
            form.setError(field, { message });
          }
        }
      }
      setLoginError(toUserMessage(error, "login"));
      form.setValue("password", "");
      submitting.current = false;
    }
  }

  return (
    <form
      noValidate
      className="flex w-full flex-col gap-5"
      onSubmit={(event) => {
        // Double-submit guard (FR-006 pending state): one request while one is in flight.
        if (submitting.current) {
          event.preventDefault();
          return;
        }
        void form.handleSubmit(async (values) => {
          submitting.current = true;
          await submit(values);
        })(event);
      }}
    >
      <FormField label={t("emailLabel")} size="auth" hideRequirementBadge required error={errors.email?.message}>
        <TextInput
          type="email"
          variant="auth"
          leftIcon={<MailIcon />}
          autoComplete="email"
          placeholder={t("emailPlaceholder")}
          {...form.register("email")}
        />
      </FormField>

      <FormField label={t("passwordLabel")} size="auth" hideRequirementBadge required error={errors.password?.message}>
        <PasswordInput
          variant="auth"
          leftIcon={<InputLockIcon />}
          autoComplete="current-password"
          placeholder={t("passwordPlaceholder")}
          {...form.register("password")}
        />
      </FormField>

      {loginError ? (
        <Alert ref={alertRef} variant="error">
          {tm(loginError)}
        </Alert>
      ) : null}

      <Button
        type="submit"
        size="lg"
        isLoading={isSubmitting}
        showLoadingSpinner={false}
        className="h-12 w-full rounded-xl"
      >
        {isSubmitting ? t("pending") : t("submit")}
      </Button>
    </form>
  );
}
