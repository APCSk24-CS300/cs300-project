"use client";

import { type Locale } from "@/i18n/config";
import { msg } from "@/i18n/message";
import { useMessages, useLocale } from "next-intl";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ProgressSignal } from "@/components/ui/progress/ProgressSignal";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { RegistrationStatusBadge } from "@/features/registrations/components/RegistrationBadges";
import { useMyRegistrations } from "@/features/registrations/hooks/useMyRegistrations";
import { toRegistrationProblem } from "@/features/registrations/mappers/registration.mapper";
import { formatDateTime, formatSpan } from "@/features/registrations/mappers/registration.format";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type { MyRegistration } from "@/features/registrations/types/registration";
import { useAuth } from "@/hooks/useAuth";
import { getDashboardPath } from "@/libs/navigation";



type PendingAction = { kind: "cancel" | "leave"; registration: MyRegistration } | null;
type Notice = { variant: "success" | "error"; text: string } | null;

/** Why the student can or cannot act on a registration right now (UC-12 A2, UC-11 step 2). */
function nextStep(r: MyRegistration, locale: Locale): string | null {
  if (r.status === "confirmed") {
    if (r.canCancel) return msg("registrations.mine.canCancel", { date: formatDateTime(r.cancellationDeadline, locale) });
    return r.activityStatus === "published" || r.activityStatus === "ongoing"
      ? msg("registrations.mine.periodEnded", { date: formatDateTime(r.cancellationDeadline, locale) })
      : null;
  }
  if (r.status === "waitlisted") return msg("registrations.mine.autoConfirm");
  if (r.status === "pending_approval") return msg("registrations.mine.waiting");
  return null;
}

function RegistrationItem({ registration, busy, onAction }: {
  registration: MyRegistration;
  busy: boolean;
  onAction: (kind: "cancel" | "leave") => void;
}) {
  const locale = useLocale();
  const t = useTranslations("registrations.mine");
  const tm = useMessage();
  const step = nextStep(registration, locale);
  return (
    <li>
      <SurfaceCard className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <div className="space-y-2"><h2 className="text-base font-semibold leading-6 text-heading">{registration.activityTitle}</h2><RegistrationStatusBadge status={registration.status} queuePosition={registration.queuePosition} /></div>
          {registration.sessions.length > 0 ? (
            <ul className="text-sm text-text">
              {registration.sessions.map((s) => (
                <li key={s.id}>
                  {tm(formatSpan(s.startsAt, s.endsAt))} · {s.location}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="text-sm text-text-muted">
            {t("registered", { date: formatDateTime(registration.registeredAt, locale) })}
            {registration.attemptNumber > 1 ? ` ${t("attempt", { number: String(registration.attemptNumber) })}` : ""}
          </p>
          {step ? <p className="text-sm text-text-muted">{tm(step)}</p> : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {registration.status !== "cancelled" ? (
            <Button href={`/student/activities/${encodeURIComponent(registration.activityId)}`} variant="activity" size="sm">
              {t("view")}<span className="sr-only"> {registration.activityTitle}</span>
            </Button>
          ) : null}
          {registration.canCancel ? (
            <Button variant="dangerOutline" size="sm" isLoading={busy} onClick={() => onAction("cancel")}>
              {t("cancel")}<span className="sr-only"> {t("forTitle", { title: registration.activityTitle })}</span>
            </Button>
          ) : null}
          {registration.canLeaveWaitlist ? (
            <Button variant="dangerOutline" size="sm" isLoading={busy} onClick={() => onAction("leave")}>
              {t("leave")}<span className="sr-only"> {t("ofTitle", { title: registration.activityTitle })}</span>
            </Button>
          ) : null}
        </div>
      </SurfaceCard>
    </li>
  );
}

/** UC-12 (track), UC-11 (cancel) and UC-13 A7 (leave the waiting list). */
export function MyRegistrationsView({ service = registrationService }: { service?: RegistrationService }) {
  const t = useTranslations("registrations.mine");
  const copy = useMessages().registrations.content;
  const COPY = copy.myRegistrations;
  const tm = useMessage();
  const state = useMyRegistrations(service);
  const { user } = useAuth();
  const [pending, setPending] = useState<PendingAction>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  async function run(action: NonNullable<PendingAction>) {
    setPending(null);
    setBusyId(action.registration.id);
    setNotice(null);
    try {
      if (action.kind === "cancel") {
        await service.cancelRegistration(action.registration.id);
        setNotice({ variant: "success", text: msg("registrations.mine.cancelled", { title: action.registration.activityTitle }) });
      } else {
        await service.leaveWaitlist(action.registration.id);
        setNotice({ variant: "success", text: msg("registrations.mine.left", { title: action.registration.activityTitle }) });
      }
    } catch (error) {
      // A2 / A3 / A5: explain, keep the previous state, refresh to show the current status.
      setNotice({ variant: "error", text: toRegistrationProblem(error).message });
    } finally {
      setBusyId(null);
      state.reload();
    }
  }

  let content;
  if (state.status === "loading") {
    content = (
      <div role="status" aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">{t("loading")}</span>
        <ProgressSignal />
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-32 w-full rounded-card" />
        ))}
      </div>
    );
  } else if (state.status === "forbidden") {
    content = <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  } else if (state.status === "error") {
    content = <ErrorState title={COPY.errorTitle} description={COPY.errorDescription} retryLabel={copy.retry} onRetry={state.reload} />;
  } else if (state.status === "empty") {
    content = (
      <EmptyState
        title={COPY.emptyTitle}
        description={COPY.emptyDescription}
        action={<Button href="/student/activities" variant="activity">{COPY.emptyAction}</Button>}
      />
    );
  } else {
    content = (
      <ul aria-label={COPY.listLabel} className="stagger flex flex-col gap-3">
        {state.registrations.map((r) => (
          <RegistrationItem
            key={r.id}
            registration={r}
            busy={busyId === r.id}
            onAction={(kind) => setPending({ kind, registration: r })}
          />
        ))}
      </ul>
    );
  }

  return (
    <>
      {notice ? (
        <Alert variant={notice.variant} className="mb-4">
          {tm(notice.text)}
        </Alert>
      ) : null}
      {content}
      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === "leave" ? t("leaveQuestion") : t("cancelQuestion")}
        confirmLabel={pending?.kind === "leave" ? t("leave") : t("cancel")}
        cancelLabel={t("keep")}
        confirmVariant="danger"
        cancelVariant="activity"
        onConfirm={() => pending && void run(pending)}
        onCancel={() => setPending(null)}
      >
        {pending?.kind === "leave"
          ? t("leaveBody", { title: pending.registration.activityTitle })
          : pending
            ? t("cancelBody", { title: pending.registration.activityTitle })
            : null}
      </ConfirmDialog>
    </>
  );
}
