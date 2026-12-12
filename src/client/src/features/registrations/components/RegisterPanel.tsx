"use client";

import { useMessage } from "@/i18n/useMessage";
import { useTranslations, useLocale } from "next-intl";
import { useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { RegistrationStatusBadge } from "@/features/registrations/components/RegistrationBadges";
import { toRegistrationProblem } from "@/features/registrations/mappers/registration.mapper";
import { formatDateTime, formatSpan } from "@/features/registrations/mappers/registration.format";
import type { RegistrationService } from "@/features/registrations/services/registration.service";
import type {
  ActivityRegistrationDetail,
  RegisterResult,
  RegistrationProblem,
} from "@/features/registrations/types/registration";

type RegisterPanelProps = {
  activity: ActivityRegistrationDetail;
  service: RegistrationService;
  /** Called after any change (success or a rule failure that changed availability) so the page reloads. */
  onChanged: (result: RegisterResult | null) => void;
  /** A failed attempt to show above the page (kept by the page across reloads); null clears it. */
  onProblem: (problem: RegistrationProblem | null) => void;
  followAction?: ReactNode;
};

type Pending = { joinWaitlist: boolean } | null;

/**
 * The register / join-waiting-list action of UC-10 and UC-13. Shows why registration is unavailable
 * (A2 closed, A3 not eligible, A5 full), lets the student pick sessions (A11, A12 warning), confirms
 * (A1: dismissing creates nothing), and handles the schedule-conflict warning (A6: continue or cancel).
 */
export function RegisterPanel({ activity, service, onChanged, onProblem, followAction }: RegisterPanelProps) {
  const locale = useLocale();
  const t = useTranslations("registrations.panel");
  const tm = useMessage();
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const [confirming, setConfirming] = useState<Pending>(null);
  const [conflict, setConflict] = useState<{ joinWaitlist: boolean; problem: RegistrationProblem } | null>(null);
  const [busy, setBusy] = useState(false);

  const mine = activity.myRegistration;
  const belowMinimum =
    activity.hasSelectableSessions &&
    activity.minSessionsRequired !== null &&
    sessionIds.length > 0 &&
    sessionIds.length < activity.minSessionsRequired;

  async function submit(joinWaitlist: boolean, acknowledgeConflicts: boolean) {
    setConfirming(null);
    setBusy(true);
    onProblem(null);
    try {
      const result = await service.register(activity.id, {
        sessionIds: activity.hasSelectableSessions ? sessionIds : undefined,
        joinWaitlist,
        acknowledgeConflicts,
      });
      setConflict(null);
      setSessionIds([]);
      onChanged(result);
    } catch (error) {
      const next = toRegistrationProblem(error);
      if (next.code === "SCHEDULE_CONFLICT") {
        setConflict({ joinWaitlist, problem: next });
      } else {
        setConflict(null);
        onProblem(next);
        // Availability changed under us (A7, A8): reload so the page shows the current state.
        if (next.code && ["ACTIVITY_FULL", "WAITLIST_AVAILABLE", "SESSION_FULL", "ALREADY_REGISTERED", "REGISTRATION_CLOSED"].includes(next.code)) {
          onChanged(null);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: string) {
    setSessionIds((current) => (current.includes(id) ? current.filter((s) => s !== id) : [...current, id]));
  }

  let body: ReactNode;
  if (mine) {
    body = (
      <div className="flex flex-col gap-4">
        <p className="flex flex-wrap items-center gap-2 text-sm text-text">
          {t("yours")} <RegistrationStatusBadge status={mine.status} queuePosition={mine.queuePosition} />
        </p>
        <div className="grid gap-2">
          <Button variant="activitySelected" className="w-full" disabled>
            {mine.status === "waitlisted" ? t("joinWaitlist") : t("register")}
          </Button>
          {followAction}
        </div>
      </div>
    );
  } else if (activity.registrationState === "upcoming") {
    body = <Alert variant="info">{t("opensOn", { date: formatDateTime(activity.registrationOpensAt, locale) })}</Alert>;
  } else if (activity.registrationState === "closed") {
    body = <Alert variant="info">{t("closed")}</Alert>;
  } else if (!activity.eligible) {
    body = (
      <Alert variant="warning" title={t("ineligibleTitle")}>
        {activity.eligibleFaculties.length > 0
          ? t("openTo", { faculties: activity.eligibleFaculties.map((f) => f.name).join(", ") })
          : t("requirements")}
      </Alert>
    );
  } else if (activity.registrationState === "full") {
    body = activity.waitlistAvailable ? (
      <div className="flex flex-col gap-3">
        <Alert variant="warning" title={t("fullTitle")}>
          {t("fullBody")}
          {activity.waitlistCount > 0 ? ` ${t("alreadyWaiting", { count: String(activity.waitlistCount) })}` : ""}
        </Alert>
        <div className="grid gap-2"><Button variant="activity" className="w-full" isLoading={busy} onClick={() => setConfirming({ joinWaitlist: true })}>{t("joinWaitlist")}</Button>{followAction}</div>
      </div>
    ) : (
      <Alert variant="info">{t("full")}</Alert>
    );
  } else {
    const missingSession = activity.hasSelectableSessions && sessionIds.length === 0;
    body = (
      <div className="flex flex-col gap-4">
        {activity.hasSelectableSessions ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-heading">
              {t("choose")}
              {activity.minSessionsRequired ? (
                <span className="font-normal text-text-muted"> {t("minimum", { count: String(activity.minSessionsRequired) })}</span>
              ) : null}
            </legend>
            {activity.sessions.map((session) => (
              <label key={session.id} className="flex items-start gap-3 rounded-xl border border-border px-4 py-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  checked={sessionIds.includes(session.id)}
                  disabled={session.isFull || busy}
                  onChange={() => toggle(session.id)}
                />
                <span>
                  <span className="block font-medium text-heading">{tm(formatSpan(session.startsAt, session.endsAt))}</span>
                  <span className="block text-text-muted">
                    {session.location}
                    {session.capacity !== null
                      ? session.isFull
                        ? ` ${t("sessionFull")}`
                        : ` ${t("placesLeft", { count: String(session.capacity - session.confirmedCount) })}`
                      : ""}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {belowMinimum ? (
          <Alert variant="warning">
            {t("belowMinimum", { selected: String(sessionIds.length), required: String(activity.minSessionsRequired) })}
          </Alert>
        ) : null}
        <div className="grid gap-2"><Button
          variant="activity"
          className="w-full"
          isLoading={busy}
          disabled={missingSession}
          aria-describedby={missingSession ? "register-hint" : undefined}
          onClick={() => setConfirming({ joinWaitlist: false })}
        >
          {t("register")}
        </Button>{followAction}</div>
        {missingSession ? (
          <p id="register-hint" className="text-sm text-text-muted">
            {t("chooseOne")}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <section aria-labelledby="register-heading" className="flex flex-col gap-4">
      <h2 id="register-heading" className="text-lg font-semibold text-heading">
        {t("heading")}
      </h2>
      {conflict ? (
        <Alert variant="warning" title={t("conflict")}>
          {tm(conflict.problem.message)}.
          <ul className="mt-1 list-disc pl-5">
            {conflict.problem.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="activity" isLoading={busy} onClick={() => void submit(conflict.joinWaitlist, true)}>
              {t("anyway")}
            </Button>
            <Button size="sm" variant="activity" onClick={() => setConflict(null)}>
              {t("dont")}
            </Button>
          </div>
        </Alert>
      ) : (
        body
      )}
      {followAction && !mine && (activity.registrationState === "upcoming" || activity.registrationState === "closed" || !activity.eligible || (activity.registrationState === "full" && !activity.waitlistAvailable)) ? <div className="grid gap-2">{followAction}</div> : null}
      <ConfirmDialog
        open={confirming !== null}
        title={confirming?.joinWaitlist ? t("joinQuestion") : t("confirmTitle")}
        confirmLabel={confirming?.joinWaitlist ? t("join") : t("register")}
        confirmVariant="activity"
        cancelVariant="activity"
        onConfirm={() => void submit(confirming?.joinWaitlist ?? false, false)}
        onCancel={() => setConfirming(null)}
      >
        {confirming?.joinWaitlist
          ? t("joinBody", { title: activity.title })
          : activity.hasSelectableSessions
            ? t("registerSessionsBody", { title: activity.title, count: sessionIds.length, date: formatDateTime(activity.cancellationDeadline, locale) })
            : t("registerBody", { title: activity.title, date: formatDateTime(activity.cancellationDeadline, locale) })}
      </ConfirmDialog>
    </section>
  );
}
