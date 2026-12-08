"use client";

import { Button } from "@/components/ui/Button";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { registrationService } from "@/features/registrations/services/registration.service";
import type { ActivityRegistrationDetail } from "@/features/registrations/types/registration";

const MOCK_POINTS_PER_ACTIVITY = 5;

type SemesterSummary = {
  semesterName: string;
  registeredActivities: number;
  confirmedActivities: number;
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
    return { semesterName: "Current semester", registeredActivities: 0, confirmedActivities: 0, partial: false };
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
    return { semesterName: "Current semester", registeredActivities: 0, confirmedActivities: 0, partial: results.some((result) => result.status === "rejected") };
  }

  const inCurrentSemester = details.filter(({ activity }) =>
    semestersOf(activity).some((semester) => semester.id === activeSemester.id),
  );
  const expectedScoreActivities = inCurrentSemester.filter(({ registration, activity }) =>
    registration.status === "confirmed" && (activity.scoringSemester?.id == null || activity.scoringSemester.id === activeSemester.id),
  ).length;

  return {
    semesterName: activeSemester.name,
    registeredActivities: inCurrentSemester.length,
    confirmedActivities: expectedScoreActivities,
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

/** Current-semester counts use activity semester metadata; the score is a clearly labeled placeholder until DRS is available. */
export function StudentSemesterSummary() {
  const summary = useAsyncResource(loadSemesterSummary, ["student-current-semester-summary"]);
  if (summary.status === "loading") {
    return <>
      <MetricCard title="Registered activities this semester" value="…" detail="Loading your current-semester registrations." href="/student/registrations" actionLabel="View registrations" />
      <MetricCard title="Expected accumulated training score" value="…" detail="Loading the current-semester estimate." href="/student/activities" actionLabel="Browse activities" />
    </>;
  }
  if (summary.status !== "success" || !summary.data) {
    const detail = summary.status === "forbidden"
      ? "You do not have permission to view current-semester registrations."
      : "Current-semester registration details could not be loaded.";
    return <>
      <MetricCard title="Registered activities this semester" value="—" detail={detail} href="/student/registrations" actionLabel="View registrations" />
      <MetricCard title="Expected accumulated training score" value="—" detail="Mock estimate unavailable until registrations load." href="/student/activities" actionLabel="Browse activities" />
    </>;
  }

  const { semesterName, registeredActivities, confirmedActivities, partial } = summary.data;
  const expectedPoints = confirmedActivities * MOCK_POINTS_PER_ACTIVITY;
  const qualifier = partial ? " Some activity details could not be loaded." : "";
  return <>
    <MetricCard
      title="Registered activities this semester"
      value={String(registeredActivities)}
      detail={`${semesterName}${partial ? " · partial data" : ""}. Confirmed, pending, and waitlisted registrations are included.`}
      href="/student/registrations"
      actionLabel="View registrations"
    />
    <MetricCard
      title="Expected accumulated training score"
      value={`${expectedPoints} pts*`}
      detail={`Mock estimate for ${semesterName}: 5 points per confirmed activity. DRS is unavailable; actual points depend on verified participation and policy.${qualifier}`}
      href="/student/activities"
      actionLabel="Browse activities"
    />
  </>;
}
