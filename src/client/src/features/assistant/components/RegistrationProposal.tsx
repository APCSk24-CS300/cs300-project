"use client";

import { type Locale } from "@/i18n/config";
import { msg } from "@/i18n/message";
import { useMessages, useLocale } from "next-intl";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { ActivityRecommendation, AssistantActivity, RegistrationOutcome } from "@/features/assistant/types/assistant";
import { toRegistrationProblem } from "@/features/registrations/mappers/registration.mapper";
import { formatDateTime } from "@/features/registrations/mappers/registration.format";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";

type Phase = "choosing" | "running" | "done" | "dismissed";

const OUTCOME_TONE = { confirmed: "success", pending_approval: "info", waitlisted: "warning", failed: "neutral" } as const;
const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
const activityHref = (id: string) => `/student/activities/${encodeURIComponent(id)}`;

function toOutcome(status: string): RegistrationOutcome["outcome"] {
  return status === "confirmed" || status === "pending_approval" || status === "waitlisted" ? status : "failed";
}

/** Why an activity cannot be ticked, or null when it can. */
function unavailable(activity: AssistantActivity, now: number): string | null {
  if (activity.seatsLeft === 0) return msg("assistant.content.fullLabel");
  if (activity.registrationClosesAt && activity.registrationClosesAt.getTime() <= now) return msg("assistant.content.closedLabel");
  return null;
}

// Same rule as the server's schedule check (helper/scheduleOverlap.ts): touching ends do not overlap.
const sessionsOverlap = (a: AssistantActivity, b: AssistantActivity) =>
  a.sessions.some((x) => b.sessions.some((y) => x.startsAt < y.endsAt && y.startsAt < x.endsAt));

/** A ticked activity this one overlaps, so ticking both would fail at the second registration. */
function clashWith(activity: AssistantActivity, ticked: readonly AssistantActivity[]): AssistantActivity | null {
  return ticked.find((other) => other.id !== activity.id && sessionsOverlap(activity, other)) ?? null;
}

/** The small "Based on your ..." line of a recommended activity. */
function recommendationLine(recommendation: ActivityRecommendation): string {
  switch (recommendation.kind) {
    case "missing_points": return msg("assistant.proposal.reasonMissingPoints", { section: recommendation.section });
    case "preference": return msg("assistant.proposal.reasonPreference");
    case "suggestion": return msg("assistant.proposal.reasonSuggestion");
  }
}

// Kept short on purpose: View opens the activity page with seats, place and the registration window.
function details(activity: AssistantActivity, locale: Locale): string[] {
  return [activity.category, activity.startsAt ? msg("assistant.proposal.starts", { date: formatDateTime(activity.startsAt, locale) }) : null]
    .filter((part): part is string => Boolean(part));
}

/**
 * The one way to register from the assistant: a checklist of the activities an answer names, each with a
 * View link. Activities the assistant proposed (propose_registrations) start ticked; the rest start unticked,
 * so nothing is registered without a deliberate choice. Only the student's click registers, through the
 * normal registration endpoint with their own session. The results are shown per activity and handed to
 * `onDone`, which sends them back to the assistant so it can follow up (for example, when one was full).
 */
export function RegistrationProposal({
  activities,
  preselected = [],
  onDone,
  disabled = false,
  service = registrationService,
  now: nowProp,
  initialOutcomes,
  initiallyDismissed = false,
  onDismiss,
}: {
  activities: readonly AssistantActivity[];
  /** Ids the assistant proposed; they start ticked. */
  preselected?: readonly string[];
  onDone: (outcomes: RegistrationOutcome[]) => void;
  /** While another answer is on its way, confirming waits (the follow-up could not be sent). */
  disabled?: boolean;
  service?: RegistrationService;
  now?: number;
  /** Results from an earlier visit: the card shows them instead of the checkboxes. */
  initialOutcomes?: readonly RegistrationOutcome[];
  initiallyDismissed?: boolean;
  onDismiss?: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations("assistant.proposal");
  const content = useMessages().assistant.content;
  const tm = useMessage();
  const proposal = preselected.length > 0;
  // Read the clock once, when the card first appears (tests pass a fixed time).
  const [now] = useState(() => nowProp ?? Date.now());
  const [selected, setSelected] = useState<string[]>(() => {
    if (initialOutcomes) return initialOutcomes.map((o) => o.activityId);
    const ticked: AssistantActivity[] = [];
    for (const a of activities) {
      if (preselected.includes(a.id) && !unavailable(a, now) && !clashWith(a, ticked)) ticked.push(a);
    }
    return ticked.map((a) => a.id);
  });
  const tickedActivities = activities.filter((a) => selected.includes(a.id));
  const [phase, setPhase] = useState<Phase>(initialOutcomes ? "done" : initiallyDismissed ? "dismissed" : "choosing");
  const [outcomes, setOutcomes] = useState<Record<string, RegistrationOutcome>>(() =>
    Object.fromEntries((initialOutcomes ?? []).map((o) => [o.activityId, o])),
  );
  const title = proposal ? content.proposalTitle : content.pickTitle;

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  }

  async function confirm() {
    setPhase("running");
    const results: RegistrationOutcome[] = [];
    // One at a time, so seats and schedule conflicts are checked against the previous registration.
    for (const activity of activities.filter((a) => selected.includes(a.id))) {
      let result: RegistrationOutcome;
      try {
        const { registration } = await service.register(activity.id, {});
        result = { activityId: activity.id, title: activity.title, outcome: toOutcome(registration.status) };
      } catch (error) {
        result = { activityId: activity.id, title: activity.title, outcome: "failed", reason: sentence(tm(toRegistrationProblem(error).message)) };
      }
      results.push(result);
      setOutcomes((current) => ({ ...current, [activity.id]: result }));
    }
    setPhase("done");
    onDone(results);
  }

  const locked = phase !== "choosing";
  return (
    <section
      aria-label={title}
      className={`mt-1 flex w-full max-w-[85%] flex-col gap-3 rounded-2xl border bg-surface px-4 py-4 text-left sm:max-w-[75%] ${proposal ? "border-2 border-primary/30" : "border-border"}`}
    >
      <div>
        <h3 className="font-semibold text-heading">{title}</h3>
        {phase === "choosing" ? (
          <p className="text-sm text-text-muted">{proposal ? content.proposalHint : content.pickHint}</p>
        ) : null}
      </div>
      <ul className="flex flex-col gap-2">
        {activities.map((activity) => {
          const outcome = outcomes[activity.id];
          const clash = selected.includes(activity.id) ? null : clashWith(activity, tickedActivities);
          const closed = unavailable(activity, now);
          const overlap = !closed && clash ? t("overlap", { title: clash.title }) : null;
          const blockedBy = closed ?? overlap;
          return (
            <li key={activity.id} className="flex items-start justify-between gap-3 rounded-xl border border-border px-3 py-2">
              <label className="flex min-w-0 flex-1 items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 size-4 shrink-0 accent-primary"
                  checked={selected.includes(activity.id)}
                  disabled={locked || blockedBy !== null}
                  onChange={() => toggle(activity.id)}
                />
                <span className="min-w-0">
                  <span className="block font-medium text-heading">{activity.title}</span>
                  {activity.recommendation ? (
                    <span className="block text-xs italic text-primary">{tm(recommendationLine(activity.recommendation))}</span>
                  ) : null}
                  {activity.notCountingTowardSection ? (
                    <span className="block text-xs font-medium text-warning">
                      {tm(msg("assistant.proposal.notCountingTowardSection", { section: activity.notCountingTowardSection }))}
                    </span>
                  ) : null}
                  <span className="block text-sm text-text-muted">{details(activity, locale).map((part) => tm(part)).join(" · ")}</span>
                  {closed ? <span className="block text-sm text-text-muted">{tm(closed)}</span> : null}
                  {overlap ? <span className="block text-sm font-medium text-warning">{overlap}</span> : null}
                  {outcome?.reason ? (
                    <span className="block text-sm text-danger">
                      {outcome.reason}{" "}
                      <Link href={activityHref(activity.id)} className="font-semibold underline">
                        {content.openActivityLabel}
                      </Link>
                    </span>
                  ) : null}
                </span>
              </label>
              <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-center">
                {outcome ? (
                  <Badge tone={OUTCOME_TONE[outcome.outcome]} withDot>
                    {content.outcomeLabels[outcome.outcome]}
                  </Badge>
                ) : null}
                <Button variant="outline" size="sm" href={activityHref(activity.id)}>
                  {content.viewActivityLabel}
                  <span className="sr-only"> {activity.title}</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {phase === "choosing" ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={disabled || selected.length === 0} onClick={confirm}>
            {t("confirm", { count: selected.length })}
          </Button>
          {proposal ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setPhase("dismissed");
                onDismiss?.();
              }}
            >
              {content.proposalDismissLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
      {phase === "running" ? <p role="status" className="text-sm text-text-muted">{content.proposalRunning}</p> : null}
      {phase === "dismissed" ? <p className="text-sm text-text-muted">{content.proposalDismissed}</p> : null}
    </section>
  );
}
