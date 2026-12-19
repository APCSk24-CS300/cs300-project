"use client";

import { useTranslations } from "next-intl";
import { useEffect, type ReactNode } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { ProgressSignal } from "@/components/ui/progress/ProgressSignal";
import { Skeleton } from "@/components/ui/Skeleton";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { ChangePasswordForm } from "@/features/auth/components/ChangePasswordForm";
import { AvatarEditor } from "@/features/profile/components/AvatarEditor";
import { PhoneForm } from "@/features/profile/components/PhoneForm";
import { ProfileAvatar } from "@/features/profile/components/ProfileAvatar";
import { useMyProfile } from "@/features/profile/hooks/useMyProfile";
import { useAuth } from "@/hooks/useAuth";
import { getDashboardPath } from "@/libs/navigation";
import { CHANGE_PASSWORD_ANCHOR } from "@/libs/route-access";
import { ROLE_LABEL } from "@/libs/roles";
import { scrollToHash } from "@/libs/scroll";

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <SurfaceCard className="p-6 sm:p-8">
      <section aria-labelledby={id} className="flex flex-col gap-5">
        <div>
          <h2 id={id} className="text-lg font-semibold text-heading">
            {title}
          </h2>
          {description ? <p className="mt-1 text-sm text-text-muted">{description}</p> : null}
        </div>
        {children}
      </section>
    </SurfaceCard>
  );
}

function ReadOnlyField({ label, value }: { label: string; value: string | null }) {
  const t = useTranslations("profile.page");
  return (
    <div className="rounded-2xl border border-divider bg-surface-muted/40 px-4 py-3">
      <dt className="text-sm font-medium text-text-muted">{label}</dt>
      <dd className="mt-1 break-words text-base font-semibold text-heading">
        {value || <span className="font-normal text-text-muted">{t("notProvided")}</span>}
      </dd>
    </div>
  );
}

function ProfileLoading() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-6">
      <ProgressSignal />
      <SurfaceCard className="flex items-center gap-5 p-6 sm:p-8">
        <Skeleton className="size-20 rounded-full" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-6 w-48 max-w-full" />
          <Skeleton className="h-4 w-56 max-w-full" />
        </div>
      </SurfaceCard>
      <SurfaceCard className="grid gap-4 p-6 sm:grid-cols-2 sm:p-8">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </SurfaceCard>
    </div>
  );
}

/**
 * UC-03 "My profile" (plan 006 §5), inside the protected AppShell:
 * - picture (authenticated image; upload / remove, A3 / A4 / A8 / A9);
 * - account details, read-only (A6: name, email, role, and for students the ID and faculty);
 * - contact: the phone number, the one editable field (steps 3–4, A1, A5);
 * - password: the shared ChangePasswordForm, variant "profile" (A2 / A7).
 * Every saved change also refreshes the AuthProvider user, so AccountMenu follows (plan 006 O4).
 */
export function ProfilePage() {
  const t = useTranslations("profile.page");
  const tRoot = useTranslations();
  const state = useMyProfile();
  const { user, refresh } = useAuth();
  const loaded = state.profile !== null;

  // Settings links here with #change-password; the section only exists once the profile has loaded.
  useEffect(() => {
    if (!loaded || window.location.hash !== `#${CHANGE_PASSWORD_ANCHOR}`) return;
    scrollToHash(CHANGE_PASSWORD_ANCHOR);
    document.getElementById(CHANGE_PASSWORD_ANCHOR)?.focus({ preventScroll: true });
  }, [loaded]);

  if (state.status === "forbidden") {
    return <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  }

  const profile = state.profile;
  const academicInfo = profile?.academicInfo ?? null;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div aria-busy={state.status === "loading"} data-status={state.status} className="flex flex-col gap-6">
        <p className="sr-only" role="status" aria-live="polite">
          {state.status === "loading"
            ? t("loading")
            : state.status === "error"
              ? t("failedStatus")
              : t("loaded")}
        </p>

        {state.status === "loading" ? <ProfileLoading /> : null}

        {state.status === "error" ? (
          <ErrorState
            title={t("errorTitle")}
            description={t("errorDescription")}
            retryLabel={t("retry")}
            onRetry={state.retry}
          />
        ) : null}

        {profile ? (
          <>
            <Section id="profile-picture-heading" title={t("picture")}>
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
                <ProfileAvatar avatarUrl={profile.avatarUrl} name={profile.fullName} size="lg" showRetry />
                <div className="min-w-0 flex-1">
                  <AvatarEditor
                    avatarUrl={profile.avatarUrl}
                    onSaved={(avatarUrl) => {
                      state.apply({ avatarUrl });
                      void refresh();
                    }}
                  />
                </div>
              </div>
            </Section>

            <Section
              id="profile-account-heading"
              title={t("account")}
              description={t("accountDescription")}
            >
              <span className="w-fit rounded-pill bg-surface-muted px-2.5 py-0.5 text-xs font-semibold text-text-muted">
                {t("readOnly")}
              </span>
              <dl className="grid gap-4 sm:grid-cols-2">
                <ReadOnlyField label={t("fullName")} value={profile.fullName} />
                <ReadOnlyField label={t("email")} value={profile.email} />
                {user ? <ReadOnlyField label={t("role")} value={tRoot(ROLE_LABEL[user.role])} /> : null}
                {academicInfo ? (
                  <>
                    <ReadOnlyField label={t("studentNumber")} value={academicInfo.studentNumber} />
                    <ReadOnlyField label={t("faculty")} value={academicInfo.faculty?.name ?? null} />
                  </>
                ) : null}
              </dl>
              {academicInfo ? null : <p className="text-sm text-text-muted">{t("noAcademic")}</p>}
            </Section>

            <Section id="profile-contact-heading" title={t("contact")}>
              <PhoneForm
                phoneNumber={profile.phoneNumber}
                onSaved={(saved) => {
                  state.apply({ phoneNumber: saved.phoneNumber });
                  void refresh();
                }}
              />
            </Section>

            <div id={CHANGE_PASSWORD_ANCHOR} tabIndex={-1}>
              <Section id="profile-password-heading" title={t("changePassword")} description={t("passwordDescription")}>
                <ChangePasswordForm variant="profile" />
              </Section>
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
