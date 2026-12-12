"use client";

import { Button } from "@/components/ui/Button";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { registrationService } from "@/features/registrations/services/registration.service";
import type { ActivityRegistrationDetail } from "@/features/registrations/types/registration";
import { trainingScoresApi } from "@/features/student-training-scores/training-scores-api";
import { policyScoreMessages } from "@/features/student-training-scores/messages";
import { useLocale } from "next-intl";

type SemesterSummary = {
  semesterName: string;
  registeredActivities: number;
  partial: boolean;
};

function semestersOf(activity: ActivityRegistrationDetail) {
  if (activity.semesters?.length) return activity.semesters;
  return activity.semester ? [activity.semester] : [];
}

async function loadSemesterSummary(): Promise<SemesterSummary> {
  const registrations = await registrationService.listMyRegistrations();
  const activeRegistrations = registrations.filter((registration) =>
    registration.status === "confirmed" || registration.status === "pending_approval" || registration.status === "waitlisted",
  );
  if (activeRegistrations.length === 0) {
    return { semesterName: "Current semester", registeredActivities: 0, partial: false };
  }

  const results = await Promise.allSettled(
    activeRegistrations.map(async (registration) => ({
      registration,
      activity: await registrationService.getActivity(registration.activityId),
    })),
  );
  const details = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  if (details.length === 0) throw new Error("Current-semester activity details are unavailable.");

  const now = new Date();
  const activeSemester = details
    .flatMap(({ activity }) => semestersOf(activity))
    .filter((semester) => semester.startsAt <= now && semester.endsAt >= now)
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())[0];

  if (!activeSemester) {
    return { semesterName: "Current semester", registeredActivities: 0, partial: results.some((result) => result.status === "rejected") };
  }

  const inCurrentSemester = details.filter(({ activity }) =>
    semestersOf(activity).some((semester) => semester.id === activeSemester.id),
  );
  return {
    semesterName: activeSemester.name,
    registeredActivities: inCurrentSemester.length,
    partial: results.some((result) => result.status === "rejected"),
  };
}

function MetricCard({ title, value, detail, href, actionLabel }: { title: string; value: string; detail: string; href: string; actionLabel: string }) {
  return (
    <article className="flex min-h-40 flex-col justify-between gap-4 rounded-card border border-divider bg-surface p-5 shadow-card">
      <div>
        <h3 className="text-base font-semibold text-heading">{title}</h3>
        <p className="mt-3 text-3xl font-bold tabular-nums text-primary">{value}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-text-muted">{detail}</p>
      </div>
      <div className="border-t border-divider pt-3">
        <Button href={href} variant="outline" size="sm">{actionLabel}</Button>
      </div>
    </article>
  );
}

/** Show registration counts alongside the same policy score used by UC-24. */
export function StudentSemesterSummary() {
  const locale = useLocale();
  const summary = useAsyncResource(loadSemesterSummary, ["student-current-semester-summary"]);
  const score = useAsyncResource(trainingScoresApi.currentPolicySummary, []);
  const scoreCopy = policyScoreMessages[locale === "vi" ? "vi" : "en"];
  const total = score.data?.total ?? null;
  const detail = score.status === "loading" ? "Loading your current-semester training score."
    : total === 0 ? scoreCopy.effects.confirmed_zero : scoreCopy.states[score.data?.status ?? "unavailable"];
  const scores = <MetricCard title="Training scores" value={total === null ? "—" : `${total} / 100`} detail={detail}
    href="/student/training-scores" actionLabel="View training scores" />;
  if (summary.status === "loading") {
    return <>
      <MetricCard title="Registered activities this semester" value="…" detail="Loading your current-semester registrations." href="/student/registrations" actionLabel="View registrations" />
      {scores}
    </>;
  }
  if (summary.status !== "success" || !summary.data) {
    const detail = summary.status === "forbidden"
      ? "You do not have permission to view current-semester registrations."
      : "Current-semester registration details could not be loaded.";
    return <>
      <MetricCard title="Registered activities this semester" value="—" detail={detail} href="/student/registrations" actionLabel="View registrations" />
      {scores}
    </>;
  }

  const { semesterName, registeredActivities, partial } = summary.data;
  return <>
    <MetricCard
      title="Registered activities this semester"
      value={String(registeredActivities)}
      detail={`${semesterName}${partial ? " · partial data" : ""}. Confirmed, pending, and waitlisted registrations are included.`}
      href="/student/registrations"
      actionLabel="View registrations"
    />
    {scores}
  </>;
}
