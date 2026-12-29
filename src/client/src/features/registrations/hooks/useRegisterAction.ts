"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { useMessage } from "@/i18n/useMessage";
import { canSubmit, isBelowMinimum, type ActivityDetailPageModel, type RegistrationDecision } from "@/features/registrations/lib/activity-detail";
import { toRegistrationProblem } from "@/features/registrations/mappers/registration.mapper";
import type { RegistrationService } from "@/features/registrations/services/registration.service";
import type { RegisterResult, RegistrationErrorCode, RegistrationProblem } from "@/features/registrations/types/registration";

/** Availability changed under the student (UC-10 A7, A8): reload so the page shows the current state. */
export const RELOAD_ON: readonly RegistrationErrorCode[] = ["ACTIVITY_FULL", "WAITLIST_AVAILABLE", "SESSION_FULL", "ALREADY_REGISTERED", "REGISTRATION_CLOSED"];

export interface RegisterAction {
  sessionIds: string[];
  toggleSession: (id: string) => void;
  /** The confirmation dialog: null when closed. */
  confirming: { joinWaitlist: boolean } | null;
  /** A schedule conflict waiting for "Register anyway" (UC-10 A6). */
  conflict: { joinWaitlist: boolean; problem: RegistrationProblem } | null;
  busy: boolean;
  canSubmit: boolean;
  belowMinimum: boolean;
  /** Opens the confirmation for the primary action (register or join the waiting list). */
  start: () => void;
  confirm: () => void;
  cancel: () => void;
  continueAnyway: () => void;
  dismissConflict: () => void;
}

/**
 * The registration logic of the activity page, shared by the desktop card and the phone bar: which action, the confirmation, the request,
 * and what it said. Not optimistic: after any outcome that changes the activity, `onChanged` reloads the detail. Outcomes are reported as
 * one line of text through `onOutcome` (the page shows it in a toast).
 */
export function useRegisterAction({
  activityId,
  model,
  decision,
  service,
  onOutcome,
  onChanged,
}: {
  activityId: string;
  model: ActivityDetailPageModel | null;
  decision: RegistrationDecision;
  service: RegistrationService;
  onOutcome: (text: string) => void;
  onChanged: () => void;
}): RegisterAction {
  const t = useTranslations("activityDetail.outcome");
  const tm = useMessage();
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const [confirming, setConfirming] = useState<{ joinWaitlist: boolean } | null>(null);
  const [conflict, setConflict] = useState<{ joinWaitlist: boolean; problem: RegistrationProblem } | null>(null);
  const [busy, setBusy] = useState(false);


  const choose = decision.kind === "register" && decision.chooseSessions;

  // Remove selected sessions that are no longer available.
  if (model !== null) {
    const availableSessionIds = sessionIds.filter((id) =>
      model.sessions.some((session) => session.id === id && !session.isFull),
    );

    if (availableSessionIds.length !== sessionIds.length) {
      setSessionIds(availableSessionIds);
      setConfirming(null);
      setConflict(null);
    }
  }

  function describe(result: RegisterResult): string {
    const { status, queuePosition } = result.registration;
    const head =
      status === "waitlisted"
        ? queuePosition
          ? t("waitlisted", { number: String(queuePosition) })
          : t("waitlistedNoNumber")
        : status === "pending_approval"
          ? t("pending")
          : t("confirmed");
    return [head, ...result.warnings.map((w) => w.message)].join(" ");
  }

  function describeProblem(problem: RegistrationProblem): string {
    return [tm(problem.message), ...problem.details].filter(Boolean).join(" ");
  }

  async function submit(joinWaitlist: boolean, acknowledgeConflicts: boolean) {
    setConfirming(null);
    setBusy(true);
    try {
      const result = await service.register(activityId, {
        sessionIds: choose ? sessionIds : undefined,
        joinWaitlist,
        acknowledgeConflicts,
      });
      setConflict(null);
      setSessionIds([]);
      onOutcome(describe(result));
      onChanged();
    } catch (error) {
      const problem = toRegistrationProblem(error);
      if (problem.code === "SCHEDULE_CONFLICT") {
        setConflict({ joinWaitlist, problem });
        return;
      }
      setConflict(null);
      onOutcome(describeProblem(problem));
      if (problem.code && RELOAD_ON.includes(problem.code)) onChanged();
    } finally {
      setBusy(false);
    }
  }

  const ready = canSubmit(decision, sessionIds.length) && !busy;
  return {
    sessionIds,
    toggleSession: (id) => setSessionIds((current) => (current.includes(id) ? current.filter((s) => s !== id) : [...current, id])),
    confirming,
    conflict,
    busy,
    canSubmit: ready,
    belowMinimum: model !== null && choose && isBelowMinimum(model, sessionIds.length),
    start: () => {
      if (ready) setConfirming({ joinWaitlist: decision.kind === "waitlist" });
    },
    confirm: () => void submit(confirming?.joinWaitlist ?? false, false),
    cancel: () => setConfirming(null),
    continueAnyway: () => {
      if (conflict) void submit(conflict.joinWaitlist, true);
    },
    dismissConflict: () => setConflict(null),
  };
}
