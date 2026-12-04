"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ASSISTANT_CONTENT } from "@/features/assistant/config/content";
import type { AssistantActivity } from "@/features/assistant/types/assistant";
import { RegistrationStatusBadge } from "@/features/registrations/components/RegistrationBadges";
import { toRegistrationProblem } from "@/features/registrations/mappers/registration.mapper";
import { formatDateTime } from "@/features/registrations/mappers/registration.format";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type { MyRegistration, RegistrationProblem } from "@/features/registrations/types/registration";

type CardState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "registered"; registration: MyRegistration }
  | { kind: "problem"; problem: RegistrationProblem };

const activityHref = (id: string) => `/student/activities/${encodeURIComponent(id)}`;

function details(activity: AssistantActivity): string[] {
  const parts = [activity.category];
  if (activity.seatsLeft !== null) parts.push(activity.seatsLeft > 0 ? `${activity.seatsLeft} seats left` : "Full");
  if (activity.startsAt) parts.push(`Starts ${formatDateTime(activity.startsAt)}`);
  if (activity.location) parts.push(activity.location);
  if (activity.registrationClosesAt) parts.push(`Registration closes ${formatDateTime(activity.registrationClosesAt)}`);
  return parts.filter((p) => p !== "");
}

const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/**
 * One activity the answer names. Register calls the normal registration endpoint with the student's own
 * session, exactly like the activity page; the assistant itself never registers anyone. Cases the card
 * cannot finish (sessions to choose, a schedule conflict to confirm) point to the activity page.
 */
function ActivityCard({ activity, service }: { activity: AssistantActivity; service: RegistrationService }) {
  const [state, setState] = useState<CardState>({ kind: "idle" });

  async function register() {
    setState({ kind: "busy" });
    try {
      const result = await service.register(activity.id, {});
      setState({ kind: "registered", registration: result.registration });
    } catch (error) {
      setState({ kind: "problem", problem: toRegistrationProblem(error) });
    }
  }

  return (
    <li className="rounded-2xl border border-border bg-surface px-4 py-3 text-left">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="font-semibold text-heading">{activity.title}</p>
          <p className="text-sm text-text-muted">{details(activity).join(" · ")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" size="sm" href={activityHref(activity.id)}>
            {ASSISTANT_CONTENT.viewActivityLabel}
          </Button>
          {state.kind === "registered" ? (
            <RegistrationStatusBadge status={state.registration.status} queuePosition={state.registration.queuePosition} />
          ) : (
            <Button size="sm" isLoading={state.kind === "busy"} onClick={register}>
              {state.kind === "busy" ? ASSISTANT_CONTENT.registeringLabel : ASSISTANT_CONTENT.registerLabel}
            </Button>
          )}
        </div>
      </div>
      {state.kind === "problem" ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {sentence(state.problem.message)}{" "}
          <Link href={activityHref(activity.id)} className="font-semibold underline">
            {ASSISTANT_CONTENT.openActivityLabel}
          </Link>
        </p>
      ) : null}
    </li>
  );
}

/** The activities an answer names, under the assistant's bubble. */
export function ActivityCards({
  activities,
  service = registrationService,
}: {
  activities: readonly AssistantActivity[];
  service?: RegistrationService;
}) {
  return (
    <ul aria-label={ASSISTANT_CONTENT.activitiesLabel} className="mt-1 flex w-full max-w-[85%] flex-col gap-2 sm:max-w-[75%]">
      {activities.map((activity) => (
        <ActivityCard key={activity.id} activity={activity} service={service} />
      ))}
    </ul>
  );
}
